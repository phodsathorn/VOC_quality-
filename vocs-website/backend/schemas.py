"""Pydantic request models shared by several routers.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
from pydantic import BaseModel
from typing import Optional

# ==================================================================
# Phase W2: ALERT 5-STEP WORKFLOW, SLA ENGINE & WORK ORDERS
# ==================================================================
class WorkOrderCreateRequest(BaseModel):
    box_id: str = "BOX-001"
    task_type: str
    title: str
    checklist: Optional[dict] = {}
    notes: Optional[str] = ""
    assignee: Optional[str] = None
    due_date: Optional[str] = None
    priority: Optional[str] = None
    status: Optional[str] = None
