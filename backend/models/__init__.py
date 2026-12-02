"""SQLAlchemy ORM models mirroring database/schema.sql.

Kept deliberately close to the DDL: one class per table, explicit column
types, and no business logic. Service layer owns all rules.
"""

from backend.models.base import Base
# Import all models so relationships resolve
from backend.models import (  # noqa: F401
    campus,
    complaint,
    people,
    reference,
)

__all__ = ["Base"]
