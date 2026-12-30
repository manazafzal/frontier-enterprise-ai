"""Generate a simple dependency-free risk/coverage plot from the development ledger."""

import json
from pathlib import Path

e = Path("evidence")
report = json.loads((e / "development.json").read_text())
base = [r for r in json.loads((e / "model-ledger.json").read_text()) if r["method"] == "char"]
y = {r["id"]: r["y"] for r in json.loads((e / "dev-labels.json").read_text())}
threshold = report["models"]["char"]["threshold"]
rows = []
for width in [0, 0.025, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.60, 0.70]:
    accepted = [r for r in base if abs(r["score"] - threshold) > width]
    error = sum(r["label"] != y[r["case_id"]] for r in accepted)
    rows.append(
        dict(
            width=width,
            coverage=len(accepted) / len(base),
            accepted_error=error / len(accepted) if accepted else None,
            accepted=len(accepted),
            errors=error,
        )
    )
(e / "risk-coverage.json").write_text(json.dumps(rows, indent=2))
w, h = 680, 380
x = lambda v: 80 + 520 * v
yy = lambda v: 310 - 230 * v
pts = " ".join(
    f"{x(r['coverage']):.1f},{yy(r['accepted_error']):.1f}" for r in rows if r["accepted_error"] is not None
)
svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
<title>Character classifier risk vs coverage</title><rect width="{w}" height="{h}" fill="#f6f5ef"/>
<text x="40" y="30" font-family="sans-serif" font-size="20">Development only · selective classifier</text>
<text x="40" y="51" font-family="sans-serif" font-size="13">60 development cases · not field evidence</text>
<path d="M80 80 V310 H600" fill="none" stroke="#264748"/>
<text x="260" y="355" font-family="sans-serif" font-size="14">Coverage among 60 cases</text>
<text x="12" y="70" font-family="sans-serif" font-size="12">Accepted error rate</text>
<polyline points="{pts}" fill="none" stroke="#1b7774" stroke-width="3"/>
"""
for v in [0, 0.25, 0.5, 0.75, 1]:
    svg += f'<text x="{x(v)-10:.0f}" y="330" font-size="11">{v:.2f}</text>'
    svg += f'<text x="46" y="{yy(v)+4:.0f}" font-size="11">{v:.2f}</text>'
for r in rows:
    if r["accepted_error"] is not None:
        svg += f'<circle cx="{x(r["coverage"]):.1f}" cy="{yy(r["accepted_error"]):.1f}" r="4" fill="#1b7774"/>'

# Plot actual local-ablation point measurements on the same axes.
arms = json.loads((e / "routing.json").read_text())["arms"]
arm_points = []
colors = ["#8f4e28", "#b31c42", "#7647a0", "#006ea6", "#777777"]
for k, v in arms.items():
    a = v["overall"]
    accepted = a.get("accepted", 0)
    if not accepted:
        continue
    coverage = accepted / a["n"]
    err = (accepted - a.get("correct", 0)) / accepted
    color = colors[len(arm_points) % len(colors)]
    arm_points.append(dict(arm=k, coverage=coverage, accepted_error=err))
    svg += f'<circle cx="{x(coverage):.1f}" cy="{yy(err):.1f}" r="6" fill="{color}"><title>{k}</title></circle>'
    svg += f'<text x="90" y="{70+16*len(arm_points)}" fill="{color}" font-size="11">{k}</text>'
(e / "arm-risk-coverage.json").write_text(json.dumps(arm_points, indent=2))
(e / "risk-coverage.svg").write_text(svg + "</svg>")
