"""Local campus account authentication and HMAC-signed session management."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from pydantic import BaseModel, Field

from zhihui_qilu.core.enums import UserRole


def _hash_password(password: str, salt: str) -> str:
    """Derive a salted PBKDF2-HMAC-SHA256 digest for local credential storage."""
    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return base64.urlsafe_b64encode(derived).decode("ascii")


@dataclass(frozen=True)
class _AccountRecord:
    user_id: str
    display_name: str
    role: UserRole
    college: str
    salt: str
    password_hash: str


class LoginRequest(BaseModel):
    """Credentials submitted from the campus login spread."""

    account: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)
    role: UserRole = UserRole.STUDENT
    remember: bool = True


class AuthSession(BaseModel):
    """Verified user session returned to the frontend workspace."""

    token: str
    user_id: str
    session_id: str
    role: UserRole
    display_name: str
    college: str
    issued_at: str
    expires_at: str


class AuthError(ValueError):
    """Raised when credentials or session tokens are invalid."""


class AuthService:
    """Manage campus account verification and revocable HMAC-signed tokens."""

    def __init__(self, secret_key: str) -> None:
        self._secret = secret_key.encode("utf-8")
        self._revoked: set[str] = set()
        self._accounts: dict[str, _AccountRecord] = {}
        self._seed_default_accounts()

    def _seed_default_accounts(self) -> None:
        seeds = (
            ("202411900103", "林清川", UserRole.STUDENT, "信息科学与工程学院", "sdnu2026"),
            ("demo-student", "同学", UserRole.STUDENT, "山东师范大学", "sdnu2026"),
            ("T2024001", "陈知行", UserRole.COUNSELOR, "学生工作处", "sdnu2026"),
            ("ADMIN001", "平台管理员", UserRole.ADMINISTRATOR, "信息化工作办公室", "sdnu2026"),
        )
        for user_id, name, role, college, raw_pw in seeds:
            salt = hashlib.sha256(f"zhq-salt:{user_id}".encode("utf-8")).hexdigest()[:16]
            self._accounts[user_id.lower()] = _AccountRecord(
                user_id=user_id,
                display_name=name,
                role=role,
                college=college,
                salt=salt,
                password_hash=_hash_password(raw_pw, salt),
            )

    def login(self, req: LoginRequest) -> AuthSession:
        """Verify account, role, and password; issue an HMAC-signed session token."""
        key = req.account.strip().lower()
        record = self._accounts.get(key)
        if record is None:
            raise AuthError("未找到该学号或工号，请核对后重试")
        if record.role != req.role:
            role_labels = {
                UserRole.STUDENT: "学生",
                UserRole.COUNSELOR: "辅导员",
                UserRole.ADMINISTRATOR: "管理员",
            }
            raise AuthError(f"该账号对应的身份为「{role_labels[record.role]}」，请先切换身份标签")
        candidate_hash = _hash_password(req.password, record.salt)
        if not hmac.compare_digest(candidate_hash, record.password_hash):
            raise AuthError("登录密码不正确，请检查大小写后重试")

        now = datetime.now(timezone.utc)
        ttl = timedelta(days=7) if req.remember else timedelta(hours=12)
        expires = now + ttl
        session_id = f"sess-{secrets.token_hex(8)}"
        payload = {
            "uid": record.user_id,
            "sid": session_id,
            "role": record.role.value,
            "name": record.display_name,
            "college": record.college,
            "iat": int(now.timestamp()),
            "exp": int(expires.timestamp()),
        }
        token = self._sign(payload)
        return AuthSession(
            token=token,
            user_id=record.user_id,
            session_id=session_id,
            role=record.role,
            display_name=record.display_name,
            college=record.college,
            issued_at=now.isoformat(),
            expires_at=expires.isoformat(),
        )

    def verify_token(self, token: str) -> AuthSession | None:
        """Validate token signature, expiry, and revocation status."""
        if not token or token in self._revoked or "." not in token:
            return None
        body_b64, sig_b64 = token.rsplit(".", 1)
        expected_sig = self._hmac_b64(body_b64)
        if not hmac.compare_digest(sig_b64, expected_sig):
            return None
        try:
            padded = body_b64 + "=" * (-len(body_b64) % 4)
            data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        except Exception:
            return None
        now_ts = int(datetime.now(timezone.utc).timestamp())
        if int(data.get("exp", 0)) <= now_ts:
            return None
        try:
            role = UserRole(data["role"])
        except Exception:
            return None
        return AuthSession(
            token=token,
            user_id=str(data["uid"]),
            session_id=str(data["sid"]),
            role=role,
            display_name=str(data.get("name", "用户")),
            college=str(data.get("college", "山东师范大学")),
            issued_at=datetime.fromtimestamp(int(data.get("iat", now_ts)), tz=timezone.utc).isoformat(),
            expires_at=datetime.fromtimestamp(int(data["exp"]), tz=timezone.utc).isoformat(),
        )

    def logout(self, token: str) -> bool:
        """Revoke an active token so subsequent requests cannot reuse it."""
        if not token:
            return False
        self._revoked.add(token)
        return True

    def list_accounts(self) -> list[dict[str, str]]:
        """Return non-sensitive campus account summaries for administrator inspection."""
        role_labels = {
            UserRole.STUDENT: "学生",
            UserRole.COUNSELOR: "辅导员",
            UserRole.ADMINISTRATOR: "管理员",
        }
        return [
            {
                "user_id": rec.user_id,
                "display_name": rec.display_name,
                "role": rec.role.value,
                "role_label": role_labels[rec.role],
                "college": rec.college,
            }
            for rec in self._accounts.values()
        ]

    def _sign(self, payload: dict[str, object]) -> str:
        raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        body_b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
        return f"{body_b64}.{self._hmac_b64(body_b64)}"

    def _hmac_b64(self, body_b64: str) -> str:
        digest = hmac.new(self._secret, body_b64.encode("ascii"), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
