"""Shared EasyEDA Standard exchange & SVG schematic drawing primitives.

Used by both `production_modules/generate_schematic.py` and
`current_wroom32/generate_schematic.py` so neither script relies on `exec()`.
"""
from __future__ import annotations

from collections import defaultdict
import json
from xml.sax.saxutils import escape


class Sheet:
    """Stateful builder for EasyEDA Standard JSON + matching SVG preview."""

    def __init__(self) -> None:
        self.shapes: list[str] = []
        self.svg: list[str] = []
        self.parts: list[dict] = []
        self.nets: defaultdict[str, list[str]] = defaultdict(list)
        self.counter: int = 0

    def uid(self) -> str:
        self.counter += 1
        return "gge" + str(self.counter)

    def text(
        self,
        x,
        y,
        s,
        size=12,
        color="#24344b",
        bold=False,
        target=None,
    ) -> None:
        item = (
            f'T~L~{x}~{y}~0~{color}~Arial~{size}pt~'
            f'{"bold" if bold else ""}~normal~~comment~{s}~1~start~{self.uid()}~0'
        )
        (self.shapes if target is None else target).append(item)
        self.svg.append(
            f'<text x="{x}" y="{y}" fill="{color}" font-family="Arial,sans-serif" '
            f'font-size="{size*1.2}" font-weight="{"bold" if bold else "normal"}">'
            f"{escape(s)}</text>"
        )

    def line(self, x1, y1, x2, y2, color="#8b2635", target=None, width=1.5) -> None:
        (self.shapes if target is None else target).append(
            f"PL~{x1} {y1} {x2} {y2}~{color}~{width}~0~none~{self.uid()}~0"
        )
        self.svg.append(
            f'<path d="M{x1},{y1} L{x2},{y2}" stroke="{color}" stroke-width="{width}" fill="none"/>'
        )

    def rect(self, x, y, w, h, color="#8b2635", target=None, fill="none") -> None:
        (self.shapes if target is None else target).append(
            f"R~{x}~{y}~~~{w}~{h}~{color}~1~0~{fill}~{self.uid()}~0"
        )
        self.svg.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{color}"/>'
        )

    def wire(self, x1, y1, x2, y2) -> None:
        self.shapes.append(
            f"W~{x1} {y1} {x2} {y2}~#16803b~1~0~none~{self.uid()}~0"
        )
        self.svg.append(
            f'<path d="M{x1},{y1} L{x2},{y2}" stroke="#16803b" stroke-width="1.5" fill="none"/>'
        )

    def label(self, x, y, name, anchor="start") -> None:
        self.shapes.append(
            f"N~{x}~{y}~0~#16803b~{name}~{self.uid()}~{anchor}~{x}~{y-4}~Arial~9pt~0"
        )
        self.svg.append(
            f'<text x="{x}" y="{y-4}" text-anchor="{anchor}" fill="#16803b" '
            f'font-family="Arial" font-size="11">{escape(name)}</text>'
        )

    def pin(self, x, y, num, name, direction, target) -> None:
        dx = 20 if direction == "left" else -20
        anchor = "start" if dx > 0 else "end"
        target.append(
            f"P~show~0~{num}~{x}~{y}~{180 if dx>0 else 0}~{self.uid()}~0^^{x}~{y}"
            f"^^M {x} {y} h {dx}~#8b2635^^1~{x+dx+(5 if dx>0 else -5)}~{y+4}~0~{name}"
            f"~{anchor}~Arial~9pt^^1~{x+dx/2}~{y-5}~0~{num}~middle~Arial~7pt^^0~{x+dx}~{y}"
            f"^^0~M {x+dx} {y}"
        )
        self.svg.append(
            f'<path d="M{x},{y} h{dx}" stroke="#8b2635"/>'
            f'<text x="{x+dx+(5 if dx>0 else -5)}" y="{y+4}" text-anchor="{anchor}" '
            f'font-size="11" fill="#8b2635">{escape(name)}</text>'
        )

    def lib(self, ref, value, x, y, body, connections, kind="module") -> None:
        attrs = "name`" + value + "`pre`" + ref + "`package``BOM_Scope`" + kind
        body.insert(
            0,
            f"T~P~{x}~{y-30}~0~#24344b~Arial~11pt~bold~normal~~comment~{ref}~1~start~{self.uid()}~0",
        )
        body.insert(
            1,
            f"T~N~{x}~{y-13}~0~#24344b~Arial~10pt~~normal~~comment~{value}~1~start~{self.uid()}~0",
        )
        self.svg.append(
            f'<text x="{x}" y="{y-30}" font-size="14" font-weight="bold" fill="#24344b">{escape(ref)}</text>'
            f'<text x="{x}" y="{y-13}" font-size="12" fill="#24344b">{escape(value)}</text>'
        )
        self.shapes.append(
            f"LIB~{x}~{y}~{attrs}~0~0~{self.uid()}~0#@$" + "#@$".join(body)
        )
        self.parts.append(
            {"reference": ref, "value": value, "scope": kind, "pins": connections}
        )
        for num, name, net in connections:
            if net:
                self.nets[net].append(f"{ref}.{num} ({name})")

    def module(self, ref, value, x, y, pins, w=220) -> None:
        body: list[str] = []
        h = 30 + len(pins) * 30
        self.rect(x, y, w, h, target=body)
        for i, (num, name, net) in enumerate(pins):
            py = y + 30 + i * 30
            self.pin(x - 20, py, num, name, "left", body)
            if net:
                self.wire(x - 120, py, x - 20, py)
                self.label(x - 120, py, net)
            else:
                self.shapes.append(
                    f"O~{x-20}~{py}~{self.uid()}~M{x-24},{py-4} L{x-16},{py+4} "
                    f"M{x-16},{py-4} L{x-24},{py+4}~#8b2635~0"
                )
        self.lib(ref, value, x, y, body, pins)

    def passive(self, ref, value, x, y, n1, n2, kind="R") -> None:
        b: list[str] = []
        # Pin names and numbers are hidden for conventional two-terminal parts.
        for px, num, dx in [(x - 40, 1, 20), (x + 40, 2, -20)]:
            b.append(
                f"P~show~0~{num}~{px}~{y}~{180 if dx>0 else 0}~{self.uid()}~0^^{px}~{y}"
                f"^^M {px} {y} h {dx}~#8b2635^^0~{px}~{y}~0~{num}~start~Arial~9pt"
                f"^^0~{px}~{y}~0~{num}~start~Arial~7pt^^0~{px+dx}~{y}^^0~M {px+dx} {y}"
            )
            self.svg.append(f'<path d="M{px},{y} h{dx}" stroke="#8b2635"/>')
        if kind in ("R", "F"):
            self.rect(x - 20, y - 7, 40, 14, target=b)
        elif kind == "C":
            self.line(x - 20, y, x - 5, y, target=b)
            self.line(x + 5, y, x + 20, y, target=b)
            self.line(x - 5, y - 12, x - 5, y + 12, target=b)
            self.line(x + 5, y - 12, x + 5, y + 12, target=b)
        elif kind == "SW":
            self.line(x - 20, y, x + 15, y - 12, target=b)
            self.line(x + 15, y, x + 20, y, target=b)
        elif kind == "D":
            # 1 = anode, 2 = cathode.
            self.line(x - 20, y, x - 10, y, target=b)
            self.line(x + 10, y, x + 20, y, target=b)
            for a in [
                (x - 10, y - 10, x - 10, y + 10),
                (x - 10, y - 10, x + 10, y),
                (x - 10, y + 10, x + 10, y),
                (x + 10, y - 12, x + 10, y + 12),
            ]:
                self.line(*a, target=b)
        self.wire(x - 75, y, x - 40, y)
        self.label(x - 75, y, n1, "end")
        self.wire(x + 40, y, x + 75, y)
        self.label(x + 75, y, n2)
        self.lib(
            ref,
            value,
            x - 18,
            y - 7,
            b,
            [(1, "A" if kind == "D" else "1", n1), (2, "K" if kind == "D" else "2", n2)],
            "carrier",
        )

    def zone(self, x, y, w, h, title) -> None:
        self.rect(x, y, w, h, color="#9aafc4")
        self.text(x + 20, y + 30, title, 16, bold=True)

    def easyeda_json(self, name: str, width: int, height: int) -> str:
        doc = {
            "head": {
                "docType": "1",
                "editorVersion": "6.5.51",
                "newgId": True,
                "c_para": {"name": name},
            },
            "canvas": (
                f"CA~{width}~{height}~#FFFFFF~yes~#CCCCCC~10~{width}~{height}"
                "~line~10~pixel~5~0~0"
            ),
            "shape": self.shapes,
            "BBox": {"x": 0, "y": 0, "width": width, "height": height},
            "colors": {},
        }
        return json.dumps(doc, ensure_ascii=False, indent=2)

    def svg_document(self, width: int, height: int) -> str:
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
            f'viewBox="0 0 {width} {height}"><rect width="{width}" height="{height}" '
            f'fill="#fff"/>' + "".join(self.svg) + "</svg>"
        )
