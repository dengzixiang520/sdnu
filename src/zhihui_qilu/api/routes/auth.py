"""Campus login, session inspection, and logout routes."""

from fastapi import APIRouter, Header, HTTPException, Request, status

from zhihui_qilu.auth_service import AuthError, AuthSession, LoginRequest

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


@router.post("/login", response_model=AuthSession)
async def login(body: LoginRequest, request: Request) -> AuthSession:
    """Authenticate a campus user and issue a signed session token."""
    try:
        return request.app.state.container.auth.login(body)
    except AuthError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc


@router.get("/me", response_model=AuthSession)
async def current_session(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthSession:
    """Return the active verified session for a bearer token."""
    token = _extract_bearer(authorization)
    session = request.app.state.container.auth.verify_token(token or "")
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="登录状态已失效，请重新登录")
    return session


@router.post("/logout")
async def logout(
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict[str, bool]:
    """Revoke the current session token."""
    token = _extract_bearer(authorization)
    revoked = request.app.state.container.auth.logout(token or "")
    return {"success": True, "revoked": revoked}
