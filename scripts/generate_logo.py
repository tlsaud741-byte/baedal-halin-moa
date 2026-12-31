import os
from PIL import Image, ImageDraw

os.makedirs("assets/store", exist_ok=True)

# 4x supersampling (2400x2400) -> Lanczos downscale to exact 600x600
S = 4
W = 600 * S
H = 600 * S

# Solid opaque coral-orange background (visible in both light & dark mode, NO rounded outer corners)
img = Image.new("RGB", (W, H), (255, 92, 53))
draw = ImageDraw.Draw(img)

# Subtle clean diagonal two-tone background
draw.polygon([(W, int(H * 0.38)), (W, H), (int(W * 0.24), H)], fill=(238, 72, 36))

# Build a smooth rounded price-tag polygon mask by drawing clean straight segments
# Shadow offset slightly down-right
def draw_tag(d, ox, oy, fill):
    # Tag body: left vertical x=116, top y=170, bottom y=430, slant start x=362, tip x=478
    pts = [
        (int((116 + ox) * S), int((170 + oy) * S)),
        (int((362 + ox) * S), int((170 + oy) * S)),
        (int((478 + ox) * S), int((300 + oy) * S)),
        (int((362 + ox) * S), int((430 + oy) * S)),
        (int((116 + ox) * S), int((430 + oy) * S)),
    ]
    # Draw thick rounded stroke to round all vertices smoothly with zero bumps!
    stroke = int(34 * S)
    d.polygon(pts, fill=fill)
    for i in range(len(pts)):
        p1 = pts[i]
        p2 = pts[(i + 1) % len(pts)]
        d.line([p1, p2], fill=fill, width=stroke)
    r = stroke // 2
    for px, py in pts:
        d.ellipse([px - r, py - r, px + r, py + r], fill=fill)

# Soft shadow (clean darker coral)
draw_tag(draw, 10, 16, (206, 56, 26))

# Main crisp white tag
draw_tag(draw, 0, 0, (255, 255, 255))

# Punch hole on right side of tag
hx, hy = int(398 * S), int(300 * S)
hr = int(28 * S)
draw.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=(242, 78, 42))

# Crisp "%" discount symbol centered in the left rectangular area (x: 116..350 -> center 236)
cx, cy = int(242 * S), int(300 * S)
dx, dy = int(52 * S), int(58 * S)
line_w = int(26 * S)
p_top = (cx + dx, cy - dy)
p_bot = (cx - dx, cy + dy)
draw.line([p_top, p_bot], fill=(255, 92, 53), width=line_w)
cap = line_w // 2
draw.ellipse([p_top[0] - cap, p_top[1] - cap, p_top[0] + cap, p_top[1] + cap], fill=(255, 92, 53))
draw.ellipse([p_bot[0] - cap, p_bot[1] - cap, p_bot[0] + cap, p_bot[1] + cap], fill=(255, 92, 53))

# Top-left and bottom-right % rings
r_out = int(28 * S)
r_in = int(12 * S)
for (rx, ry) in [(cx - dx + int(2 * S), cy - dy + int(10 * S)), (cx + dx - int(2 * S), cy + dy - int(10 * S))]:
    draw.ellipse([rx - r_out, ry - r_out, rx + r_out, ry + r_out], fill=(255, 92, 53))
    draw.ellipse([rx - r_in, ry - r_in, rx + r_in, ry + r_in], fill=(255, 255, 255))

final = img.resize((600, 600), Image.Resampling.LANCZOS)
out_path = "assets/store/app-logo-600x600.png"
final.save(out_path, format="PNG", optimize=True)

check = Image.open(out_path)
assert check.size == (600, 600)
assert check.mode == "RGB"
print(f"Saved {out_path}: size={check.size}, mode={check.mode}, bytes={os.path.getsize(out_path)}")
