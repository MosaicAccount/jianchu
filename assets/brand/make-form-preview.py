#!/usr/bin/env python3
"""
把「填完长什么样」画出来，方便对照微信后台的表单自查。

不是给用户上传的素材，只是本地预览图，所以尺寸/字体都按屏幕阅读来定。
用法：python3 assets/brand/make-form-preview.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent
FONT = "/System/Library/Fonts/STHeiti Medium.ttc"
FONT_LIGHT = "/System/Library/Fonts/STHeiti Light.ttc"

W, H = 760, 620
BG = (255, 255, 255)
LABEL = (60, 60, 60)
VALUE = (30, 30, 30)
HINT = (150, 150, 150)
LINE = (232, 232, 232)

NAME = "简厨食单"
SHORT = "简厨"
INTRO = (
    "简厨是一个离线菜谱工具，收录 374 道家常菜，按素菜、荤菜、水产、"
    "早餐等 10 个分类浏览，支持按菜名和食材搜索、随机挑菜、收藏。"
    "每道菜都有原料用量和分步做法，打开即用，无需登录。"
)


def f(size: int, light: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_LIGHT if light else FONT, size)


def wrap(d: ImageDraw.ImageDraw, text: str, font, width: int) -> list[str]:
    lines, cur = [], ""
    for ch in text:
        if d.textlength(cur + ch, font=font) > width:
            lines.append(cur)
            cur = ch
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


def main() -> None:
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    label_x, field_x = 40, 190
    field_w = W - field_x - 40

    # 名称
    y = 48
    d.text((label_x, y + 10), "小程序名称", font=f(22), fill=LABEL)
    d.rounded_rectangle([field_x, y, field_x + field_w, y + 52], 6, outline=LINE, width=2)
    d.text((field_x + 16, y + 13), NAME, font=f(24), fill=VALUE)
    d.text((field_x + field_w - 70, y + 18), f"{len(NAME) * 2}/30", font=f(16, True), fill=HINT)

    # 简称
    y = 132
    d.text((label_x, y + 10), "小程序简称", font=f(22), fill=LABEL)
    d.rounded_rectangle([field_x, y, field_x + field_w, y + 52], 6, outline=LINE, width=2)
    d.text((field_x + 16, y + 13), SHORT, font=f(24), fill=VALUE)
    d.text((field_x + field_w - 60, y + 18), f"{len(SHORT) * 2}/10", font=f(16, True), fill=HINT)
    d.text(
        (field_x, y + 62),
        "从名称中按顺序截取，任务栏显示的就是这两个字",
        font=f(16, True),
        fill=HINT,
    )

    # 头像
    y = 236
    d.text((label_x, y + 10), "小程序头像", font=f(22), fill=LABEL)
    icon = Image.open(OUT / "avatar-144.png").convert("RGB")
    img.paste(icon, (field_x, y))
    d.rounded_rectangle([field_x, y, field_x + 144, y + 144], 6, outline=LINE, width=2)

    # 圆形预览
    cx = field_x + 144 + 40
    mask = Image.new("L", (144, 144), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, 143, 143], fill=255)
    img.paste(icon, (cx, y), mask)
    d.text((cx + 40, y + 160), "列表里是圆形", font=f(15, True), fill=HINT)

    # 48px 任务栏尺寸
    small = icon.resize((48, 48), Image.LANCZOS)
    smask = Image.new("L", (48, 48), 0)
    ImageDraw.Draw(smask).ellipse([0, 0, 47, 47], fill=255)
    img.paste(small, (cx + 200, y + 48), smask)
    d.text((cx + 176, y + 108), "48px 任务栏", font=f(15, True), fill=HINT)

    # 介绍
    y = 420
    d.text((label_x, y + 10), "小程序介绍", font=f(22), fill=LABEL)
    box_h = 150
    d.rounded_rectangle([field_x, y, field_x + field_w, y + box_h], 6, outline=LINE, width=2)
    lines = wrap(d, INTRO, f(19), field_w - 32)
    for i, line in enumerate(lines):
        d.text((field_x + 16, y + 14 + i * 30), line, font=f(19), fill=VALUE)
    d.text(
        (field_x + field_w - 70, y + box_h - 30),
        f"{len(INTRO)}/120",
        font=f(16, True),
        fill=HINT,
    )

    img.save(OUT / "form-preview.png", optimize=True)
    print(f"form-preview.png  {(OUT / 'form-preview.png').stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
