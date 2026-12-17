# -*- coding: utf-8 -*-
"""DeepSeek balance placement mockup (comparison figure), drawn with PIL."""
from PIL import Image, ImageDraw, ImageFont

S = 2
W, H = 1600, 1200
BG = (243, 244, 246)
CARD = (255, 255, 255)
BORDER = (220, 221, 222)
INK = (15, 17, 21)
INK2 = (90, 94, 102)
MUTED = (129, 133, 140)
FAINT = (236, 237, 239)
BLUE = (77, 107, 254)
BLUE_L = (121, 159, 252)
BLUE_BG = (232, 237, 255)
GREEN = (21, 128, 61)
GREEN_BG = (220, 252, 231)
AMBER = (180, 83, 9)
AMBER_BG = (254, 243, 199)
AMBER_L = (245, 158, 11)
RED = (185, 28, 28)
RED_BG = (254, 226, 226)
GO = (43, 138, 102)
GLM = (142, 91, 216)
KIMI = (26, 123, 217)
DS = (77, 107, 254)

FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"

img = Image.new("RGB", (W * S, H * S), BG)
d = ImageDraw.Draw(img)


def font(size, bold=False):
    return ImageFont.truetype(FONT, int(size * S), index=2 if bold else 0)


def text(xy, s, size, color, bold=False, anchor="la"):
    d.text((xy[0] * S, xy[1] * S), s, font=font(size, bold), fill=color, anchor=anchor)


def tw(s, size, bold=False):
    return d.textlength(s, font=font(size, bold)) / S


def rrect(box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle([v * S for v in box], radius=r * S, fill=fill, outline=outline, width=int(width * S))


def hline(x1, x2, y, color=FAINT, width=1):
    d.line((x1 * S, y * S, x2 * S, y * S), fill=color, width=int(width * S))


def wrap(s, size, maxw, bold=False):
    lines, cur = [], ""
    for ch in s:
        if ch == "\n":
            lines.append(cur)
            cur = ""
        elif tw(cur + ch, size, bold) > maxw and cur:
            lines.append(cur)
            cur = ch
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


def paragraph(x, y, s, size, color, maxw, bold=False, lh=None):
    lh = lh or size * 1.6
    for line in wrap(s, size, maxw, bold):
        text((x, y), line, size, color, bold)
        y += lh
    return y


def section(x, y, s):
    text((x, y), s, 21, INK, True)
    return y + 34


def badge(x, y, value, fg, bg, size=14):
    vw = tw(value, size, True)
    rrect((x, y, x + vw + 16, y + size + 10), 7, fill=bg)
    text((x + 8, y + (size + 10) / 2), value, size, fg, True, "lm")
    return x + vw + 16


# ── page header ───────────────────────────────────────────────────────────
rrect((60, 50, 232, 84), 17, fill=BLUE_BG)
text((146, 67), "UI 方案 · DeepSeek 余额", 15, BLUE, True, "mm")
text((60, 100), "DeepSeek 余额放在哪里？", 38, INK, True)
text((60, 152), "推荐：侧边栏「用量」组件的第一行，做成一行式钱包卡（没有额度窗口，不占额度卡的高度）", 18, INK2)

# ── left column: option A widget mock ────────────────────────────────────
LX, LY, LW = 60, 208, 590
text((LX, LY), "方案 A · 推荐", 15, BLUE, True)
PY = LY + 28
PH = 596
rrect((LX + 2, PY + 5, LX + LW + 2, PY + PH + 5), 18, fill=(230, 232, 235))
rrect((LX, PY, LX + LW, PY + PH), 18, fill=CARD, outline=BORDER)

il, ir = LX + 22, LX + LW - 22
hy = PY + 24
text((il, hy), "用量", 21, INK, True)
text((ir, hy + 3), "设置", 14, MUTED, anchor="ra")
text((ir - tw("设置", 14) - 16, hy + 3), "刷新", 14, MUTED, anchor="ra")
hline(il, ir, hy + 30)

# DeepSeek wallet row
by = hy + 50
box = (il - 6, by, ir + 6, by + 84)
rrect((box[0] - 4, box[1] - 4, box[2] + 4, box[3] + 4), 14, outline=(198, 209, 255), width=2)
rrect(box, 11, fill=(248, 250, 255), outline=BLUE, width=2)
rrect((box[0] + 1, box[1] - 22, box[0] + 62, box[1] - 2), 10, fill=BLUE)
text((box[0] + 31, box[1] - 12), "新增", 12, (255, 255, 255), True, "mm")

lx, ly = box[0] + 14, by + 10
rrect((lx, ly, lx + 38, ly + 38), 9, fill=DS)
text((lx + 19, ly + 20), "DS", 14, (255, 255, 255), True, "mm")
text((lx + 50, ly + 18), "DeepSeek", 20, INK, True, "lm")
money = "¥123.45"
mw = tw(money, 15, True)
rrect((box[2] - 14 - mw - 14, ly + 5, box[2] - 14, ly + 29), 7, fill=GREEN_BG)
text((box[2] - 14 - 7 - mw / 2, ly + 17), money, 15, GREEN, True, "mm")
text((lx + 50, ly + 50), "充值 ¥113.45 · 赠送 ¥10.00", 12, MUTED, "lm")

# OpenCode GO card
cy = by + 116
rrect((il, cy, il + 30, cy + 30), 8, fill=GO)
text((il + 15, cy + 16), "GO", 10, (255, 255, 255), True, "mm")
text((il + 40, cy + 15), "OpenCode GO", 18, INK, True, "lm")
text((ir, cy + 15), "62%", 15, INK, True, "rm")
# balance badge in header (existing pattern)
gb = "$5.01"
gw = tw(gb, 12, True)
rrect((ir - tw("62%", 15, True) - 10 - gw - 12, cy + 3, ir - tw("62%", 15, True) - 10, cy + 27), 6, fill=GREEN_BG)
text((ir - tw("62%", 15, True) - 10 - 6 - gw / 2, cy + 15), gb, 12, GREEN, True, "mm")


def window_row(y, label, pct, fill, time):
    text((il, y), label, 14, INK2)
    text((ir, y), pct, 14, INK, True, "ra")
    text((ir - tw(pct, 14, True) - 12, y), time, 11, MUTED, "ra")
    rrect((il, y + 22, ir, y + 28), 3, fill=FAINT)
    if pct != "0%":
        rrect((il, y + 22, il + (ir - il) * int(pct[:-1]) / 100, y + 28), 3, fill=fill)


window_row(cy + 38, "5 小时窗口", "62%", BLUE_L, "2 小时 14 分后重置")
window_row(cy + 84, "周窗口", "84%", AMBER_L, "3 天后重置")
hline(il, ir, cy + 122)

# GLM card
gy = cy + 138
rrect((il, gy, il + 30, gy + 30), 8, fill=GLM)
text((il + 15, gy + 16), "GLM", 9, (255, 255, 255), True, "mm")
text((il + 40, gy + 15), "GLM Code Plan", 18, INK, True, "lm")
text((ir, gy + 15), "12%", 15, INK, True, "rm")
window_row(gy + 38, "月窗口 · MCP 工具", "12%", BLUE_L, "12 天后重置")

# Kimi card
ky = gy + 100
rrect((il, ky, il + 30, ky + 30), 8, fill=KIMI)
text((il + 15, ky + 16), "K", 12, (255, 255, 255), True, "mm")
text((il + 40, ky + 15), "Kimi Code", 18, INK, True, "lm")
text((ir, ky + 15), "8%", 15, INK, True, "rm")
window_row(ky + 38, "5 小时窗口", "8%", BLUE_L, "4 小时后重置")

# footer
text((il, ky + 84), "更新于 14:02", 11, MUTED)

# ── option B: header chip ────────────────────────────────────────────────
BY = PY + PH + 36
text((LX, BY), "方案 B · 备选", 15, MUTED, True)
hy2 = BY + 30
rrect((LX, hy2, LX + LW, hy2 + 58), 12, fill=CARD, outline=(240, 180, 180), width=2)
text((LX + 20, hy2 + 29), "用量", 19, INK, True, "lm")
chip = "¥123.45"
cw = tw(chip, 13, True)
rrect((LX + 64, hy2 + 17, LX + 64 + cw + 16, hy2 + 41), 7, fill=GREEN_BG)
text((LX + 64 + 8, hy2 + 29), chip, 13, GREEN, True, "lm")
text((LX + LW - 18, hy2 + 29), "设置", 13, MUTED, "rm")
text((LX + LW - 18 - tw("设置", 13) - 14, hy2 + 29), "刷新", 13, MUTED, "rm")
text((LX, hy2 + 70), "不推荐：侧栏窄，余额会挤掉「刷新 / 设置」；也放不下充值、赠送明细和低额提示。", 13, INK2)

# ── right column ────────────────────────────────────────────────────────
RX, RW = 706, 834
ry = 208
ry = section(RX, ry, "为什么是这里")


def bullet(y, n, head, body):
    r = 12
    d.ellipse((RX * S, y * S, (RX + 2 * r) * S, (y + 2 * r) * S), fill=BLUE_BG)
    text((RX + r, y + r), str(n), 13, BLUE, True, "mm")
    text((RX + 2 * r + 12, y - 1), head, 16, INK, True)
    y2 = paragraph(RX + 2 * r + 12, y + 22, body, 14, INK2, RW - 36)
    return max(y + 2 * r, y2) + 16


ry = bullet(ry, 1, "一眼可见 · 第一行", "DeepSeek 余额归零会直接停掉整个 DSH，比其他订阅额度更要紧；放在列表最上面，不用点开、不用滚动。")
ry = bullet(ry, 2, "一行就够 · 不做进度条", "DeepSeek 只有余额，没有 5 小时 / 周 / 月窗口；头像 + 名称 + 金额一行，侧栏不增高。")
ry = bullet(ry, 3, "复用余额能力", "≤ 5 变黄、≤ 1 变红，变化时数字滚动并飘出差值；悬停看总额 / 充值 / 赠送，与其他服务商一致。")
ry = bullet(ry, 4, "一次接入 · 四处同步", "侧边栏组件、插件设置页、macOS 桌面面板与 /provider-usage 命令共用同一份数据。")

# low balance states
ry += 10
ry = section(RX, ry, "低额状态（沿用现有规则）")
sx = RX
for value, label, fg, bg in [("¥123.45", "正常", GREEN, GREEN_BG), ("¥4.20", "偏低", AMBER, AMBER_BG), ("¥0.80", "告急", RED, RED_BG)]:
    end = badge(sx, ry, value, fg, bg, 14)
    text((end + 8, ry + 12), label, 13, MUTED, "lm")
    sx = end + 8 + tw(label, 13) + 26
ry += 58

# settings page card
ry = section(RX, ry, "插件设置页同步一张卡")
rrect((RX, ry, RX + RW, ry + 78), 11, fill=CARD, outline=BORDER)
rrect((RX + 16, ry + 18, RX + 50, ry + 52), 9, fill=DS)
text((RX + 33, ry + 35), "DS", 12, (255, 255, 255), True, "mm")
text((RX + 62, ry + 26), "DeepSeek", 16, INK, True, "lm")
text((RX + 62, ry + 48), "启用 · 凭据 DEEPSEEK_API_KEY · 实时用量", 12, MUTED, "lm")
# toggle
rrect((RX + RW - 62, ry + 27, RX + RW - 18, ry + 47), 10, fill=(34, 197, 94))
d.ellipse(((RX + RW - 40) * S, (ry + 29) * S, (RX + RW - 20) * S, (ry + 45) * S), fill=(255, 255, 255))
ry += 100

# data source note
text((RX, ry), "数据：GET https://api.deepseek.com/user/balance", 13, MUTED)
text((RX, ry + 21), "鉴权 Bearer DEEPSEEK_API_KEY → is_available 与 balance_infos[]", 13, MUTED)
text((RX, ry + 42), "（total_balance / granted_balance / topped_up_balance，CNY 或 USD）", 13, MUTED)

img = img.resize((W, H), Image.LANCZOS)
img.save("mockups/deepseek-balance-placement.png")
print("saved", img.size)
