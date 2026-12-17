"""Role-gated backend endpoints for Counselor Desk and Administrator Console."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status

from zhihui_qilu.api.dependencies import get_development_context
from zhihui_qilu.core.enums import UserRole
from zhihui_qilu.core.models import RequestContext

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


def require_counselor_or_admin(context: RequestContext = Depends(get_development_context)) -> RequestContext:
    if context.role not in {UserRole.COUNSELOR, UserRole.ADMINISTRATOR}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅辅导员或管理员可访问育人工作台")
    return context


def require_administrator(context: RequestContext = Depends(get_development_context)) -> RequestContext:
    if context.role != UserRole.ADMINISTRATOR:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅管理员可访问平台管理控制台")
    return context


@router.get("/counselor-summary")
async def get_counselor_summary(
    request: Request,
    context: RequestContext = Depends(require_counselor_or_admin),
) -> dict[str, Any]:
    """Aggregate privacy-safe counselor overview: alerts, bookings, wall messages, and feedback."""
    container = request.app.state.container
    alerts = await container.wellbeing.list_counselor_alerts()
    bookings = await container.wellbeing.list_bookings()
    wall_messages = await container.wellbeing.list_wall_messages()
    feedback = await container.feedback.summary()
    return {
        "success": True,
        "data": {
            "operator": {"user_id": context.user_id, "role": context.role.value},
            "alerts": alerts,
            "bookings": bookings,
            "wall_messages": wall_messages,
            "feedback": feedback,
            "privacy_boundary": "仅返回预警档位、次数、时间与预约记录，不包含学生随笔或对话原文",
        },
    }


@router.get("/overview")
async def get_admin_overview(
    request: Request,
    context: RequestContext = Depends(require_administrator),
) -> dict[str, Any]:
    """Aggregate administrator governance view: accounts, pending UGC, stock, and gateway audits."""
    container = request.app.state.container
    accounts = container.auth.list_accounts()
    pending = [item.model_dump(mode="json") for item in container.innovation.review_hall.pending()]
    products = container.points_service.get_exchange_products()
    leaderboard = container.points_service.get_leaderboard(10)
    feedback = await container.feedback.summary()
    audits = []
    for ev in list(container.audit_events)[-25:]:
        if hasattr(ev, "model_dump"):
            audits.append(ev.model_dump(mode="json"))
        elif isinstance(ev, dict):
            audits.append(ev)
        else:
            audits.append({"detail": str(ev)})

    role_matrix = [
        {
            "role": "student",
            "label": "学生端",
            "entry_route": "/",
            "scope": "OWNER（仅本人随笔/对话/计划）",
            "capabilities": "心情打卡与自评、课表与AA分账、模拟复试/笔记/周计划/学业预警、竞赛检索与UGC提交、公文起草重排、积分打卡与兑换",
        },
        {
            "role": "counselor",
            "label": "辅导员端",
            "entry_route": "/counselor",
            "scope": "AUTHORIZED_STAFF（仅结构化预警摘要）",
            "capabilities": "预警总览与学生一页纸、谈心预约受理、谈心台账登记与TXT/CSV/PDF导出、匿名寄语墙发布、宿舍检查共性隐患分析",
        },
        {
            "role": "administrator",
            "label": "管理员端",
            "entry_route": "/admin",
            "scope": "平台审核与治理权限",
            "capabilities": "竞赛UGC审核与积分核定、获奖积分实名发放、兑换商城库存监控与核销、校园账号目录与安全网关审计查看",
        },
    ]

    return {
        "success": True,
        "data": {
            "operator": {"user_id": context.user_id, "role": context.role.value},
            "accounts": accounts,
            "pending_competitions": pending,
            "exchange_products": products,
            "leaderboard": leaderboard,
            "feedback": feedback,
            "audit_events": list(reversed(audits)),
            "role_matrix": role_matrix,
        },
    }
