#!/usr/bin/env python3
"""
生成小程序头像（144x144 PNG）。

为什么用脚本而不是直接给一张图：
头像以后可能要改配色/改字形，脚本能保证每次输出尺寸、留白、圆角安全区一致，
也方便在 CI 或换机器时重新生成。

设计约束（来自微信后台的提示）：
  - 建议 144x144，png 最佳，不超过 2M
  - 头像在列表里会被裁成圆形，所以主体必须落在中心圆内
  - 小尺寸下要能认出来 → 只用「碗 + 热气」两个形状，不加文字

用法：
  python3 assets/brand/make-avatar.py
输出：
  assets/brand/avatar-144.png   上传用
  assets/brand/avatar-512.png   备用（商店/宣传图）
  assets/brand/avatar-preview.png  方形 + 圆形裁切对照，仅用于自查
"""

from pathlib import Path

from PIL import Image, ImageDraw

BRAND = (232, 98, 44)        # --brand  #E8622C
BRAND_DEEP = (199, 74, 24)   # --brand-deep  #C74A18
CREAM = (255, 253, 248)      # --bg  #FFFDF8

S = 4          # 超采样倍数，先画 4 倍再缩小，边缘才不毛糙
SIZE = 144
W = SIZE * S

OUT = Path(__file__).resolve().parent


def rounded_bg(size: int) -> Image.Image:
    """品牌色底 + 极轻的纵向渐变，避免纯色在大屏上显得死板。"""
    img = Image.new("RGB", (size, size), BRAND)
    d = ImageDraw.Draw(img)
    for y in range(size):
        t = y / (size - 1)
        c = tuple(round(BRAND[i] + (BRAND_DEEP[i] - BRAND[i]) * t * 0.55) for i in range(3))
        d.line([(0, y), (size, y)], fill=c)
    return img


def draw_bowl(d: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """一只碗：上沿一条横线，下面是半圆，底部一个小圈足。"""
    top = cy - r * 0.18
    # 碗身：半圆（Pillow 的 pieslice 角度从 3 点钟方向顺时针）
    d.pieslice(
        [cx - r, top - r, cx + r, top + r],
        start=0,
        end=180,
        fill=CREAM,
    )
    # 碗口：一条略粗的横线，让「碗」和「半圆」区分开
    lip = r * 0.13
    d.rounded_rectangle(
        [cx - r * 1.04, top - lip, cx + r * 1.04, top + lip],
        radius=lip,
        fill=CREAM,
    )
    # 圈足
    foot_w, foot_h = r * 0.42, r * 0.12
    d.rounded_rectangle(
        [cx - foot_w, top + r * 0.92, cx + foot_w, top + r * 0.92 + foot_h],
        radius=foot_h / 2,
        fill=CREAM,
    )


def draw_steam(d: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """三缕热气：竖直的 S 形曲线，中间那缕略高，形成节奏。"""
    import math

    w = r * 0.10
    amp = r * 0.075
    for i, dx in enumerate((-0.44, 0.0, 0.44)):
        x0 = cx + dx * r
        h = r * (0.62 if i == 1 else 0.46)
        top = cy - h
        pts = []
        steps = 48
        for s in range(steps + 1):
            t = s / steps
            # 一个完整正弦周期，顶端收细（振幅随高度衰减）
            pts.append(
                (
                    x0 + amp * math.sin(t * 2 * math.pi) * (0.35 + 0.65 * t),
                    top + t * h,
                )
            )
        d.line(pts, fill=CREAM, width=round(w), joint="curve")
        # 两端补圆头，避免线帽被裁成方角
        for px, py in (pts[0], pts[-1]):
            d.ellipse([px - w / 2, py - w / 2, px + w / 2, py + w / 2], fill=CREAM)


def build() -> Image.Image:
    img = rounded_bg(W)
    d = ImageDraw.Draw(img)
    cx, cy = W / 2, W / 2
    r = W * 0.285
    # 热气与碗口之间留一点缝，但别太大，否则小尺寸下会看成两个不相干的图形
    draw_steam(d, cx, cy - r * 0.52, r)
    draw_bowl(d, cx, cy + r * 0.26, r)
    return img.resize((SIZE, SIZE), Image.LANCZOS)


def preview(icon: Image.Image) -> Image.Image:
    """方形 + 圆形两种裁切并排，模拟微信列表里的实际观感。"""
    pad, gap = 24, 24
    w = pad * 2 + SIZE * 2 + gap
    h = pad * 2 + SIZE
    canvas = Image.new("RGB", (w, h), (247, 243, 236))
    canvas.paste(icon, (pad, pad))
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, SIZE - 1, SIZE - 1], fill=255)
    canvas.paste(icon, (pad + SIZE + gap, pad), mask)
    return canvas


def main() -> None:
    icon = build()
    icon.save(OUT / "avatar-144.png", optimize=True)
    icon.resize((512, 512), Image.LANCZOS).save(OUT / "avatar-512.png", optimize=True)
    preview(icon).save(OUT / "avatar-preview.png", optimize=True)
    for p in sorted(OUT.glob("avatar-*.png")):
        print(f"{p.name}  {p.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
