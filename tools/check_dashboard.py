"""用开发机上的无界面浏览器验收客户看板，不接触个人助手配置或系统剪贴板。

先为开发工具安装 Playwright 和相应浏览器。可从源码或已校验的解压包运行。
每个引擎的业务测试都使用新目录和独立端口，--preview 仅额外浏览现有的本机预览。
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import time
import uuid

from playwright.sync_api import expect, sync_playwright

from accept_macos import check, fetch

PROJECT = Path(__file__).resolve().parents[1]
PAGES = dict(home="今日总览", feed="信息流", agenda="日程待办", metrics="经营分析", intel="情报雷达",
             knowledge="公司知识库", drafts="草稿决策", team="专家团队", audit="操作记录")
APP = "$HOME/Library/Application Support/老板工作台"
ENTRY = f'"{APP}/工作台"'
CLIPBOARD = """
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    async writeText(value) {
        if (window.refuseCopy) throw new Error('已拒绝');
        window.copied = value;
    }
}});
"""


@contextmanager
def service(root, home):
    data = home / "data"
    wb = home / "工作助手"
    source = root / "packaging/macos" if (root / "packaging/macos/integration.py").is_file() else root
    module = source / ("integration.py" if source != root else "installer/integration.py")
    spec = importlib.util.spec_from_file_location("test_integration", module)
    integration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(integration)
    result = integration.install(source, wb, home / "工作台")
    check(result["ok"] and result["expert"] and len(result["skills"]) == 9, "测试配置不完整")
    instance = uuid.uuid4().hex
    env = {**os.environ, "BOSS_STATION_LOCAL": "1", "BOSS_STATION_PREVIEW": "1",
           "BOSS_STATION_DATA": str(data), "WORKBUDDY_CONFIG_DIR": str(wb), "PYTHONUTF8": "1",
           "BOSS_STATION_INSTANCE": instance}
    prefix = [sys.executable, "-I", "-B", "-X", "utf8"]

    def cli(*args):
        reply = subprocess.run([*prefix, str(root / "core/cli.py"), *args], env=env, cwd=home,
                               capture_output=True, encoding="utf8", timeout=25)
        check(reply.returncode == 0, f"样本写入失败 {args} {reply.stdout} {reply.stderr}")
        return json.loads(reply.stdout)

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    control = data / "logs/service.json"
    proc = subprocess.Popen([*prefix, str(root / "core/desktop.py"), "--strict-port", "--port", str(port)],
                            env=env, cwd=home, stdin=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + 20
        while not control.is_file() and time.monotonic() < deadline and proc.poll() is None:
            time.sleep(0.05)
        check(control.is_file() and fetch(port, "/health")["instance"] == instance, "测试服务未启动")
        yield port, cli
    finally:
        if control.is_file() and json.loads(control.read_bytes()).get("instance") == instance:
            control.unlink()
        try:
            proc.wait(timeout=6)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=5)


def seed(cli, home):
    today = dt.date.today()
    previous = str(today - dt.timedelta(days=1))
    for title, start, end in [("经营例会", "09:00", "10:30"), ("材料复核", "10:00", "11:00")]:
        cli("schedule", "add", "--date", "今天", "--time", start, "--end", end, "--title", title, "--place", "会议室")
    cli("schedule", "add", "--date", "明天", "--time", "11:00", "--title", "商会交流会")
    cli("todo", "add", "--title", "核对报表", "--priority", "high", "--due", previous)
    cli("todo", "add", "--title", "确认来访名单", "--due", "明天")
    for n in range(14):
        cli("knowledge", "add", "--title", f"验收资料 {n}", "--text", f"仅供对话查阅 项目代号第{n}号",
            "--source", "虚构材料", "--category", "技术资料" if n % 2 else "公司资料")
    for title, kind, sector in [("区域项目进度", "industry", "mining"), ("海外动态", "news", "global")]:
        cli("intel", "add", "--kind", kind, "--title", title, "--source", "虚构资料", "--sector", sector,
            "--impact", "high", "--url", "https://example.org/" + kind)
    for value, date in [("200", previous), ("210", str(today))]:
        cli("intel", "quote", "--name", "虚构行情", "--value", value, "--unit", "元", "--source", "测试", "--asof", date)
    for n in range(3):
        item = cli("draft", "create", "--target", f"验收文稿 {n}", "--text",
                   f"第{n}组会议资料已收到。" + "会议资料已收到。" * 16 + "末尾私密段落")["draft"]
        if n:
            cli("draft", "confirm" if n == 1 else "reject", item["id"])
    # 即使只记录日程和草稿，也要有足够的操作记录检验翻页。
    for n in range(12):
        cli("schedule", "add", "--date", str(today + dt.timedelta(days=10 + n)), "--title", f"后续交流 {n}")
    report = home / "模拟 经营表.csv"
    report.write_text("指标,数值,单位,期间,口径,来源\n" + "".join(
        f"总回款,{n * scale},{unit},2026-{n:02d},{basis},测试报表\n"
        for unit, basis, scale in [("万元", "到账", 11), ("万美元", "外币", 7)] for n in range(1, 4)), encoding="utf-8")
    args = ("metrics", "import", "--file", str(report))
    result = cli(*args, "--digest", cli(*args)["digest"], "--apply")
    check(result["added"] == 6, "报表未按预期入库")
    cli("feed", "add", "--source", "虚构样本", "--title", "验收用来访摘要",
        "--summary", "来访团队希望核对接待安排。", "--priority", "high")

    # 仅调整临时样本的操作时间。昨天有两个业务的记录，七日前的记录应只出现在时间轴。
    source = home / "data/state.json"
    state = json.loads(source.read_bytes())
    for row, days in zip(state["audit"], (7, 1, 1, 1, 1, 1)):
        row["created_at"] = str(today - dt.timedelta(days=days)) + row["created_at"][10:]
    temp = home / "跨日操作样本.json"
    temp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    temp.replace(source)


class Dashboard:
    def __init__(self, browser, port):
        self.origin = f"http://127.0.0.1:{port}"
        self.port = port
        self.errors = []
        self.page = p = browser.new_page(viewport={"width": 1440, "height": 930}, locale="zh-CN", reduced_motion="reduce")
        p.set_default_timeout(20000)
        p.add_init_script(CLIPBOARD)
        p.on("pageerror", lambda error: self.errors.append(str(error)))
        p.on("response", lambda r: self.errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        p.route("**/*", self.local_request)
        self.loc = p.locator
        p.goto(self.origin + "/details.html", wait_until="load")
        self.ready("home")

    def local_request(self, route):
        if route.request.url.startswith(self.origin + "/") and route.request.method == "GET":
            route.continue_()
        else:
            self.errors.append(f"非本机只读请求 {route.request.method} {route.request.url}")
            route.abort()

    def ready(self, key):
        expect(self.loc("#navigation a[href][aria-current=page]")).to_have_attribute("data-page", key)
        expect(self.loc("main")).to_have_attribute("aria-busy", "false")
        expect(self.loc("#status")).to_have_text("本机已连接")
        title = self.loc(f'main [data-section="{key}"] h1' if self.loc("html").get_attribute("data-layout") == "single"
                         else "main h1")
        expect(title).to_be_visible()
        if key != "home":
            expect(title).to_have_text(PAGES[key])
        expect(self.loc("#location")).to_have_text(PAGES[key])
        expect(self.page).to_have_title(PAGES[key] + " · 老板工作台")

    def navigate(self, key):
        if self.loc(".hamburger").is_visible():
            self.loc(".hamburger").click()
        self.loc(f'#navigation a[href][data-page="{key}"]').click()
        self.ready(key)

    def copy(self, item, *expected):
        p = self.page
        p.evaluate("window.copied = ''")
        item.click()
        p.wait_for_function("() => !!window.copied")
        result = p.evaluate("window.copied")
        for part in expected:
            check(part in result, f"复制指令中缺少 {part}")
        expect(self.loc("#dialog")).not_to_be_visible()

    def finish(self):
        self.page.close()
        check(not self.errors, f"看板运行异常 {self.errors}")

    def long_page(self, *, samples=False):
        """验收默认入口、主入口数据、锚点和两种首屏布局。与分项页使用独立的浏览器存储。"""
        p = self.page.context.browser.new_page(viewport={"width": 1440, "height": 900},
                                               locale="zh-CN", reduced_motion="reduce")
        p.set_default_timeout(15000)
        p.add_init_script(CLIPBOARD)
        p.on("pageerror", lambda error: self.errors.append(f"主入口 {error}"))
        p.on("response", lambda r: self.errors.append(f"主入口 {r.status} {r.url}") if r.status >= 400 else None)
        p.on("request", lambda r: self.errors.append("本机版尝试请求未启用的消息通道")
             if "/api/wechat/" in r.url else None)
        p.route("**/*", self.local_request)
        find = p.locator
        sections = ["hero", "agenda", "intel", "live", "decide", "metrics", "audit"]
        titles = ["今日议程", "情报雷达", "消息中枢", "决策台", "经营指标", "工作留痕"]

        def open_board():
            p.goto(self.origin + "/", wait_until="load")
            expect(find("#onlineLabel")).to_have_text("本机已连接")
            expect(find("#sec-hero")).to_have_attribute("aria-busy", "false")
            active("hero")

        def go(key):
            find(f'#boardNav a[href="#sec-{key}"]').click()
            active(key)

        def active(key):
            target = "#sec-" + key
            expect(find("main > section:visible")).to_have_attribute("id", target[1:])
            check(p.evaluate("window.scrollY") == 0, f"切换到 {key} 时整页滚动")
            expect(find("#boardNav [aria-current=page]")).to_have_attribute("href", target)
            expect(find(target)).to_be_in_viewport()
            check(find(target).bounding_box()["y"] >= find("#top").bounding_box()["height"] - 2,
                  f"{key} 被固定栏遮挡")

        def layout(view, width, height):
            p.set_viewport_size({"width": width, "height": height})
            p.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
            sizes = p.evaluate("""() => {
                const rect=sel=>document.querySelector(sel)?.getBoundingClientRect();
                const actual=document.documentElement;
                const globe=rect('#globe'), bar=rect('.stats');
                const mini=rect('.boss-trends__minis'), chart=rect('.metric-preview .boss-trends__chart');
                const nav=rect('#boardNav');
                const visible=[...document.querySelectorAll('#boardNav a')].filter(el=>{
                    const b=el.getBoundingClientRect();
                    return b.width && b.height && b.left>=-1 && b.right<=innerWidth+1 &&
                        b.top>=0 && b.bottom<=innerHeight+1 &&
                        el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
                });
                const buttons=[...document.querySelectorAll('#boardNav a, .experts-link, .calendar-line button, .stat>span:first-child')];
                const overflow=buttons.filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1);
                return [actual.scrollWidth,actual.scrollHeight,globe.width,globe.height,visible.length,
                    bar.bottom,mini&&chart?mini.top-chart.bottom:null,nav.top,
                    overflow.map(el=>el.innerText),chart?.height||0];
            }""")
            sw, sh, gw, gh, visible, bottom, gap, nav_top, overflow, plot = sizes
            check(sw <= width+1 and sh <= height+1, f"主入口{view} {width} 滚动范围异常 {sizes}")
            check(min(gw, gh) > 120, f"主入口画布尺寸错误 {sizes}")
            check(visible == 7 and nav_top > height * .7, f"主入口{view} {width} 导航显示状态错误")
            if width >= 1200:
                check(bottom <= nav_top+1, f"桌面首页被底栏遮挡 {sizes}")
            check(not overflow, f"主入口{view} {width} 操作或标签溢出 {overflow}")
            for key in sections[1:] + ["hero"]:
                go(key)
                viewport, content, offset, excess = find("main").evaluate(
                    "m=>[m.clientHeight,m.scrollHeight,m.scrollTop,m.scrollWidth-m.clientWidth]")
                screens = 1 if (width >= 981 and height >= 650) or (key == "metrics" and not samples) else 2
                check(abs(content - screens * viewport) <= 1 and not offset and excess <= 1,
                      f"{view} {width} {key} 应占{screens}屏，实测 {content}/{viewport}，偏移 {offset}/{excess}")
                if screens == 2 and width == 390:
                    find("#turnScreen").click()
                    expect(find("#turnScreen")).to_have_text("上一屏")
                    check(abs(find("main").evaluate("m=>m.scrollTop") - viewport) <= 1, f"{key} 翻屏未到位")
                    p.keyboard.press("PageUp")
                    expect(find("#turnScreen")).to_have_text("下一屏")
                    for fraction in (.32, .76):
                        pos = find("main").evaluate("(m,r)=>{m.scrollTop=r*m.clientHeight;return m.scrollTop}", fraction)
                        check(min(abs(pos), abs(pos-viewport)) <= 1, f"{key} 停在两屏之间 {pos}")
            if samples:
                check(plot >= 90 and gap is not None and gap >= 0,
                      f"主入口{view} {width} 经营读数重叠或画布未绘制 {sizes}")
                go("metrics")
                second = find("#businessGlobe").bounding_box()["height"]
                check(0 < second < 1000, f"经营指标{view} {width} 画布高度错误 {second}")
                go("hero")

        try:
            open_board()
            expect(find("html")).to_have_attribute("data-view", "holo")
            expect(find("main > section")).to_have_count(7)
            check(find("main > section").evaluate_all("els=>els.map(el=>el.id)") ==
                  ["sec-" + key for key in sections], "主入口标题分区顺序错误")
            nav_order = sections[1:4] + ["hero"] + sections[4:]
            check(find("#boardNav a").evaluate_all("els=>els.map(el=>el.hash)") ==
                  ["#sec-" + key for key in nav_order], "底部七项导航顺序错误")
            expect(find("#boardNav")).to_have_css("position", "fixed")
            expect(find("#boardNav a")).to_have_text("日程 情报 消息 首页 决策 经营 留痕".split())
            expect(find(".block-head h2")).to_have_text([f"{i:02d}{s}" for i, s in enumerate(titles, 1)])
            expect(find(".stat>span:first-child")).to_have_text(["本次守护已读消息", "筛出的要紧事项", "待您确认的草稿", "今日日程"])
            expect(find(".stat strong b")).to_have_text(["—", "0", "1" if samples else "0", "2" if samples else "0"])
            expect(find("#stream")).to_contain_text("微信只读通道未接入")
            expect(find("#gates .gn")).to_have_text(["—"] * 4)
            expect(find("body")).to_have_class(re.compile(r"\bmasked\b"))
            expect(find(".calendar-line button")).to_have_count(7)
            find(".calendar-line button[aria-current]").click()
            expect(find("#itemBody")).to_contain_text("经营例会" if samples else "没有登记的日程")
            p.keyboard.press("Escape")
            find(".brief-cta").click()
            expect(find("#briefCopy")).to_contain_text("今日日程")
            find("#briefDialog [data-close]").click()
            find("#globeHeading button").click()
            expect(find("#hub .node")).to_have_count(10)
            p.keyboard.press("Escape")
            if samples:
                expect(find(".brief-event")).to_have_count(2)
                expect(find(".brief-event.collision")).to_have_count(2)
                find(".brief-event").first.click()
                expect(find("#itemTitle")).to_have_text("经营例会")
                p.keyboard.press("Escape")
                find("#intelPreview [data-news]").first.click()
                expect(find("#itemBody")).to_contain_text("虚构资料")
                p.keyboard.press("Escape")
                go("metrics")
                expect(find(".metric-face")).to_have_count(2)
                expect(find("#analyticsPlot [data-secondary]")).to_have_count(0)
                expect(find("#analyticsPlot .boss-trends__main circle")).to_have_count(3)
                find(".metric-face").last.click()
                expect(find(".metric-face").last).to_have_attribute("aria-pressed", "true")
                expect(find("#analyticsPlot [data-secondary]")).to_have_count(0)
                find("#analyticsPlot .boss-trends__chart").press("ArrowLeft")
                expect(find("#analyticsPlot output")).to_contain_text("2026-02")
                go("intel")
                find('#intelTabs [data-k="industry"]').click()
                expect(find("#intelList")).to_contain_text("区域项目进度")
                expect(find("#intelList")).not_to_contain_text("海外动态")
                find('#intelTabs [data-k="all"]').click()
            else:
                expect(find(".boss-trends__empty")).to_contain_text("暂无经营报表")
                expect(find(".metric-face")).to_have_count(0)
                find(".preview-empty [data-say]").click()
                p.wait_for_function("window.copied==='帮我添加日程'")
            for key in sections[1:]+["hero"]:
                go(key)
                if key == "decide":
                    expect(find("#team .mem").first).to_be_visible()
            p.keyboard.press("Control+k")
            find("#paletteInput").fill("工作留痕")
            find("#paletteInput").press("Enter")
            active("audit")
            go("hero")
            find("#settingsBtn").click()
            find("#themeBtn").click()
            expect(find("html")).to_have_attribute("data-theme", "light")
            p.keyboard.press("Escape")
            for mode in ("holo", "panel"):
                if mode == "panel":
                    find("#settingsBtn").click()
                    find('[data-look="panel"]').click()
                    p.keyboard.press("Escape")
                    p.reload(wait_until="load")
                    expect(find("#onlineLabel")).to_have_text("本机已连接")
                    expect(find("html")).to_have_attribute("data-theme", "light")
                expect(find("html")).to_have_attribute("data-view", mode)
                expect(find("#globe")).to_have_attribute("data-mode", "holo" if mode == "holo" else "radar")
                for width, height in [(1920,1080), (1366,768), (1280,720), (1024,768), (1024,600), (820,1180), (390,844), (320,700)]:
                    layout(mode, width, height)
                for key in sections[1:] + ["hero"]:
                    go(key)
                p.set_viewport_size({"width": 1440, "height": 900})
            go("agenda")
            find('#sec-agenda .section-action').click()
            expect(find("#navigation [aria-current]")).to_have_attribute("data-page", "agenda")
            find("#top .brand").click()
            expect(find("#onlineLabel")).to_have_text("本机已连接")
            check(not self.errors, f"页面异常 {self.errors}")
            print("通过底部七项导航和单区切换、切换视图、弹窗、命令面板和七档宽度检查" +
                  ("（虚构样本）" if samples else "（空数据）"), flush=True)
        finally:
            p.close()

    def cockpit_layout(self):
        width = self.page.viewport_size["width"]
        top_box = self.loc(".home-top").bounding_box()
        agenda, metrics, intel = [self.loc(selector).bounding_box() for selector in
                                  (".bento-agenda", ".bento-metrics", ".bento-intel")]
        strip = self.loc(".control-strip").bounding_box()
        if width > 1020:
            header = self.loc("#top").bounding_box()
            nav = self.loc("#rail").bounding_box()
            check(nav["y"] >= header["y"] + header["height"] - 1, "顶部胶囊导航未置于顶栏下方")
            check(top_box["y"] >= nav["y"] + nav["height"] - 1, "顶部导航遮挡首页主内容")
            check(agenda["x"] + agenda["width"] <= intel["x"] + 1 and intel["x"] + intel["width"] <= metrics["x"] + 1,
                  f"{width} 像素宽时左右双翼与中央星盘没有水平并列")
            check(strip["y"] >= max(agenda["y"] + agenda["height"], metrics["y"] + metrics["height"],
                                    intel["y"] + intel["height"]) - 1, "底部快捷条与 Bento 卡片重叠")
        else:
            check(top_box["y"] + top_box["height"] <= agenda["y"] + 2,
                  f"{width} 像素宽时应先显示问候与核心指标")

    def layout_switch(self, *, samples=False, narrow=False):
        page = self.page
        original_viewport = page.viewport_size
        root = self.loc("html")
        original_theme = root.get_attribute("data-theme")
        next_theme = "dark" if original_theme == "light" else "light"
        toggle = self.loc('#layout[data-action="layout"]')
        sections = self.loc("#workspace .deck-section[data-section]")
        expect(root).to_have_attribute("data-layout", "pages")
        toggle.press("Enter")
        expect(root).to_have_attribute("data-layout", "single")
        links = self.loc("#navigation a[href]")
        check(links.evaluate_all("links => links.map(a => a.dataset.page)") == list(PAGES), "单屏导航顺序错误")
        order = ["home", *(key for key in PAGES if key != "home")]
        expect(sections).to_have_count(len(order))
        check(sections.evaluate_all("nodes => nodes.map(n => n.dataset.section)") == order, "单屏分区顺序错误")
        expect(sections.locator(".section-number")).to_have_text([f"{i:02d}" for i in range(1, len(order))])
        # 直接滚动时，地址、导航与顶栏要跟随分区，末区也要能够定位。
        for key in ("metrics", "audit"):
            self.loc(f'.deck-section[data-section="{key}"]').evaluate("s => s.scrollIntoView({block:'start'})")
            self.ready(key)
            expect(page).to_have_url(re.compile(f"#{key}$"))
        self.navigate("feed")
        expect(page).to_have_url(re.compile(r"#feed$"))
        expect(sections).to_have_count(len(order))
        feed_number = sections.nth(1).locator(".section-number")
        expect(feed_number).to_be_in_viewport()
        self.loc("#theme").press("Space")
        expect(root).to_have_attribute("data-theme", next_theme)
        page.reload(wait_until="load")
        self.ready("feed")
        expect(root).to_have_attribute("data-layout", "single")
        expect(root).to_have_attribute("data-theme", next_theme)
        expect(feed_number).to_be_in_viewport()
        self.loc("#theme").click()
        expect(root).to_have_attribute("data-theme", original_theme)
        if narrow:
            menu = self.loc(".hamburger")
            for width in (901, 1024, 1151, 1280):
                page.set_viewport_size({"width": width, "height": 820})
                self.check_header(width)
            for width in (320, 390, 820):
                page.set_viewport_size({"width": width, "height": 820})
                self.check_header(width)
                expect(toggle).to_be_in_viewport()
                expect(menu).to_be_visible()
                menu.press("Enter")
                expect(menu).to_have_attribute("aria-expanded", "true")
                self.loc('#navigation a[data-page="agenda"]').press("Enter")
                self.ready("agenda")
                expect(menu).to_have_attribute("aria-expanded", "false")
                expect(sections.locator(".heading h1").filter(has_text=PAGES["agenda"])).to_be_in_viewport()
                size = page.evaluate("() => document.documentElement.scrollWidth")
                check(size <= width + 1, f"单屏在 {width} 像素宽时溢出至 {size} 像素")
            page.set_viewport_size(original_viewport)
            self.navigate("feed")
        if samples:
            self.single_screen_samples()
            self.navigate("feed")
        toggle.press("Enter")
        expect(root).to_have_attribute("data-layout", "pages")
        expect(sections).to_have_count(0)
        self.ready("feed")
        page.reload(wait_until="load")
        self.ready("feed")
        expect(root).to_have_attribute("data-layout", "pages")
        expect(root).to_have_attribute("data-theme", original_theme)
        self.navigate("home")

    def check_header(self, width):
        fits = self.loc("#top").evaluate("""bar => {
            const box = bar.getBoundingClientRect();
            const parts = [...bar.querySelectorAll('.hamburger,.identity,.plaque,.utilities')]
                .map(item => item.getBoundingClientRect()).filter(rect => rect.width);
            return parts.every((r,i) => r.top >= box.top - 1 && r.bottom <= box.bottom + 1 &&
                r.left >= 0 && r.right <= innerWidth + 1 && (!i || parts[i-1].right <= r.left + 1));
        }""")
        check(fits, f"{width} 像素宽时顶栏内容重叠或越界")

    def single_screen_samples(self):
        feed = self.loc('.deck-section[data-section="feed"]')
        items = feed.locator(".feed-item")
        messages = feed.locator('[data-action="feedFilter"][data-value="messages"]')
        messages.press("Enter")
        expect(messages).to_have_attribute("aria-pressed", "true")
        expect(items).to_have_count(1)
        expect(items).to_contain_text("验收用来访摘要")
        feed.locator('[data-action="feedFilter"][data-value="drafts"]').press("Enter")
        expect(items).to_have_count(3)
        # 选择不是默认首项的草稿，确保从信息流带入记录编号。
        items.filter(has_text="验收文稿 1").locator("[data-open-draft]").press("Enter")
        self.ready("drafts")
        draft = self.loc('.deck-section[data-section="drafts"]')
        expect(draft.locator("#draft-preview h2")).to_have_text("验收文稿 1")
        expect(draft.locator('.draft-choice[data-value="d-0002"]')).to_have_attribute("aria-pressed", "true")
        tomorrow = str(dt.date.today() + dt.timedelta(days=1))
        self.page.goto(f"{self.origin}/details.html#agenda?date={tomorrow}", wait_until="load")
        self.ready("agenda")
        self.page.reload(wait_until="load")
        self.ready("agenda")
        agenda = self.loc('.deck-section[data-section="agenda"]')
        expect(agenda.locator("#date")).to_have_value(tomorrow)
        expect(agenda.locator(".event")).to_have_text(re.compile("商会交流会"))

    def first_run(self):
        p = self.page
        expect(self.loc(".stat")).to_have_count(4)
        expect(self.loc(".hero")).to_contain_text("从一份晨报开始")
        expect(self.loc(".stat strong")).to_have_text(["0项", "0项", "0份", "0条"])
        self.loc('.month-grid [aria-current="date"]').click()
        self.ready("agenda")
        expect(self.loc("#date")).to_have_value(str(dt.date.today()))
        p.go_back()
        self.ready("home")
        expect(self.loc("html")).to_have_attribute("data-theme", "dark")
        for theme in ("light", "dark"):
            self.loc("#theme").click()
            expect(self.loc("html")).to_have_attribute("data-theme", theme)
            p.reload(wait_until="load")
            self.ready("home")
            expect(self.loc("html")).to_have_attribute("data-theme", theme)
            self.cockpit_layout()
        expect(self.loc(".hamburger")).not_to_be_visible()
        links = self.loc("#navigation a[href]")
        expect(links).to_have_count(len(PAGES))
        check(links.evaluate_all("links => links.map(a => a.dataset.page)") == list(PAGES), "九页导航顺序错误")
        expect(self.loc("#navigation button")).to_have_count(0)
        self.layout_switch(narrow=True)
        self.loc(".top-search").click()
        expect(self.loc("#lookup")).to_be_visible()
        p.keyboard.press("Escape")
        expect(self.loc("#dialog")).not_to_be_visible()
        self.ready("home")
        self.loc('[data-action="morning"]').click()
        expect(self.loc("#dialog")).to_contain_text("尚未导入经营报表")
        self.copy(self.loc('#dialog [data-action="copy"]'), ENTRY, "brief --kind morning")
        p.evaluate("window.refuseCopy = true")
        self.loc(".quick").first.click()
        expect(self.loc("#manual")).to_be_visible()
        check("boss-schedule/SKILL.md" in self.loc("#manual").input_value(), "手动复制框缺少工作台指令")
        p.keyboard.press("Escape")
        p.evaluate("window.refuseCopy = false")
        expect(self.loc("#dialog")).not_to_be_visible()
        self.loc(".helper").click()
        self.loc('#dialog a[href*="knowledge"]').click()
        self.ready("knowledge")
        expect(self.loc(".document")).to_have_count(7)
        self.loc(".document summary").first.click()
        expect(self.loc(".document[open]")).to_contain_text("复制晨报指令")
        p.keyboard.press("Control+k")
        self.loc("#lookup").fill("经营分析")
        self.loc("#lookup").press("Enter")
        self.ready("metrics")
        expect(self.loc("main")).to_contain_text("准备第一份经营报表")
        p.go_back()
        self.ready("knowledge")
        p.go_forward()
        self.ready("metrics")
        p.evaluate("location.hash = 'missing'")
        self.ready("home")
        check(p.url.endswith("#home"), "未知地址未恢复为首页")
        self.loc(".top-search").click()
        self.loc("#lookup").fill("晚间回顾")
        self.copy(self.loc("#choices button"), ENTRY, "brief --kind evening")
        self.navigate("audit")
        expect(self.loc(".activity-total strong")).to_have_text("0")
        expect(self.loc('[data-action="auditDate"] b')).to_have_text(["0"] * 7)
        expect(self.loc(".log-row")).to_have_count(0)
        self.navigate("home")

    def audit_checks(self):
        self.navigate("audit")
        logs = fetch(self.port, "/api/audit")["audit"]
        today = dt.date.fromisoformat(fetch(self.port, "/api/overview")["agenda"]["date"])
        days = [str(today - dt.timedelta(days=i)) for i in range(6, -1, -1)]
        bars = self.loc('[data-action="auditDate"]')
        check(bars.evaluate_all("nodes => nodes.map(el => el.dataset.value)") == days, "近七日日期或顺序错误")

        def activity(records):
            counts = [sum(row["created_at"][:10] == day for row in records) for day in days]
            expect(self.loc(".activity-total strong")).to_have_text(str(sum(counts)))
            expect(bars.locator("b")).to_have_text([str(n) for n in counts])

        def timeline(records):
            expect(self.loc(".log-row")).to_have_count(len(records))
            if records:
                expect(self.loc(".log-row strong")).to_have_text([item["action"] for item in records])
                expect(self.loc(".log-row p")).to_have_text([item["detail"] for item in records if item["detail"]])

        check(len(logs) > 30, "操作记录不足以覆盖完整列表与摘要的差异")
        activity(logs)
        timeline(logs[:20])
        self.loc('[data-action="auditPage"]').last.press("Enter")
        timeline(logs[20:40])
        expect(self.loc(".timeline h2")).to_be_focused()
        expect(self.loc('.timeline [data-action="auditPage"]').first).to_be_enabled()

        # 与写入样本的操作名称核对，避免只验证按钮选中而遗漏错误分组或先翻页后筛选。
        def filter_logs(kind, *actions):
            subset = [row for row in logs if row["action"] in actions]
            check(bool(subset), f"缺少 {kind} 操作样本")
            tab = self.loc(f'[data-action="auditFilter"][data-value="{kind}"]')
            tab.press("Enter")
            expect(tab).to_have_attribute("aria-pressed", "true")
            activity(subset)
            timeline(subset[:20])
            return subset

        filter_logs("metrics", "导入经营报表")
        filter_logs("knowledge", "新增公司资料")
        filter_logs("intel", "录入情报", "新增行情", "更新行情")
        filter_logs("drafts", "生成草稿", "确认草稿", "放弃草稿")
        agenda = filter_logs("agenda", "记入日程", "记入待办")
        yesterday = bars.nth(5)
        yesterday.press("Enter")
        expect(yesterday).to_have_attribute("aria-pressed", "true")
        dated = [row for row in logs if row["created_at"][:10] == days[5]]
        intersection = [row for row in dated if row in agenda]
        check(0 < len(intersection) < len(dated), "昨天必须有多个业务的记录才能核对交叉筛选")
        timeline(intersection)
        activity(agenda)
        self.loc('[data-action="auditFilter"][data-value="all"]').press("Enter")
        timeline(dated)
        yesterday.press("Enter")
        expect(yesterday).to_have_attribute("aria-pressed", "false")
        timeline(logs[:20])
        self.loc('[data-action="auditFilter"][data-value="agenda"]').press("Enter")
        bars.first.press("Enter")
        timeline([])
        self.loc('[data-action="auditReset"]').press("Enter")
        expect(self.loc(".timeline h2")).to_be_focused()
        expect(self.loc('[data-action="auditFilter"][data-value="all"]')).to_have_attribute("aria-pressed", "true")
        expect(self.loc('[data-action="auditDate"][aria-pressed="true"]')).to_have_count(0)
        activity(logs)
        timeline(logs[:20])

        clock = re.compile(r"^\d{2,}:[0-5]\d:[0-5]\d$")
        expect(self.loc("#service-label")).to_have_text("已连接")
        expect(self.loc("#uptime")).to_have_text(clock)
        route = "**/api/audit"
        self.page.route(route, lambda handle: handle.abort())
        try:
            self.loc("#refresh").click()
            expect(self.loc("#problem")).to_be_visible()
            expect(self.loc("#service-label")).to_have_text("连接中断")
            expect(self.loc("#uptime")).to_have_text("暂不可用")
            timeline(logs[:20])
            self.copy(self.loc('.service-panel [data-action="copy"]'), f'/bin/bash "{APP}/诊断老板工作台.command"')
        finally:
            self.page.unroute(route)
        self.loc('#problem [data-action="refresh"]').click()
        self.ready("audit")
        expect(self.loc("#problem")).not_to_be_visible()
        expect(self.loc("#service-label")).to_have_text("已连接")
        expect(self.loc("#uptime")).to_have_text(clock)
        timeline(logs[:20])

    def with_samples(self):
        p = self.page
        self.loc("#refresh").click()
        expect(self.loc(".stat strong")).to_have_text(["2项", "2项", "1份", "2条"])
        self.layout_switch(samples=True)
        self.loc('[data-action="morning"]').click()
        expect(self.loc("#dialog")).to_contain_text("时间冲突")
        expect(self.loc("#dialog")).to_contain_text("较 2026-02 +50.00%")
        self.loc('#dialog [aria-label="关闭窗口"]').click()
        metric = self.loc(".wing-metric").nth(1)
        value = metric.locator("b").inner_text()
        metric.click()
        self.ready("metrics")
        expect(self.loc('.kpi[aria-pressed="true"] strong')).to_have_text(value)
        expect(self.loc(".series-data b").first).to_have_text(value)
        self.navigate("home")
        self.navigate("feed")
        items = self.loc(".feed-list .feed-item")
        expect(items.first).to_be_visible()
        messages = self.loc('.feed-tabs [data-value="messages"]')
        messages.click()
        expect(messages).to_have_attribute("aria-pressed", "true")
        expect(items.filter(has_text="验收用来访摘要")).to_be_visible()
        draft_tab = self.loc('.feed-tabs [data-value="drafts"]')
        draft_tab.click()
        expect(draft_tab).to_have_attribute("aria-pressed", "true")
        expect(items.filter(has_text="验收用来访摘要")).to_have_count(0)
        expect(items.filter(has_text="验收文稿").first).to_be_visible()
        expect(self.loc(".feed-list")).not_to_contain_text("末尾私密段落")
        self.navigate("agenda")
        expect(self.loc(".event .danger")).to_have_count(2)
        self.copy(self.loc('.event [data-action="copy"]').first, "schedule list --id s-0001", str(dt.date.today()))
        self.loc('.tab[data-value="overdue"]').click()
        expect(self.loc(".todo-row")).to_have_count(1)
        self.copy(self.loc('.todo-row [data-action="copy"]'), "todo list --id t-0001")
        self.loc(".week-strip .day").nth(1).click()
        expect(self.loc(".event")).to_have_count(1)
        expect(self.loc(".event")).to_contain_text("商会交流会")
        self.copy(self.loc('.event [data-action="copy"]'), "schedule list --id s-0003", str(dt.date.today() + dt.timedelta(days=1)))
        self.loc('[data-action="next"]').click()
        expect(self.loc("#date")).to_have_value(str(dt.date.today() + dt.timedelta(days=7)))
        self.loc('[data-action="today"]').click()
        expect(self.loc("#date")).to_have_value(str(dt.date.today()))
        self.navigate("metrics")
        expect(self.loc(".kpi")).to_have_count(2)
        for unit, expected in [("万美元", "21万美元"), ("万元", "33万元")]:
            self.loc(".kpi").filter(has_text=unit).first.click()
            expect(self.loc(".series-data div")).to_have_count(3)
            expect(self.loc(".series-data")).to_contain_text(expected)
            expect(self.loc(".chart circle")).to_have_count(3)
        self.navigate("intel")
        expect(self.loc(".story")).to_have_count(2)
        self.loc('[data-value="industry"]').click()
        expect(self.loc(".story")).to_have_count(1)
        expect(self.loc(".story")).to_contain_text("区域项目进度")
        expect(self.loc(".quote")).to_contain_text("+5%")
        expect(self.loc(".quote circle")).to_have_count(2)
        self.navigate("knowledge")
        expect(self.loc(".document")).to_have_count(12)
        self.loc('[data-action="knowledgePage"]').last.press("Enter")
        expect(self.loc(".document")).to_have_count(9)
        expect(self.loc(".results h2")).to_be_focused()
        category = self.loc('[data-action="category"][data-value="技术资料"]')
        category.press("Enter")
        expect(self.loc(".document")).to_have_count(7)
        expect(category).to_be_focused()
        expect(category).to_have_attribute("aria-pressed", "true")
        self.loc("#query").fill("项目代号第3号")
        self.loc("#query").press("Enter")
        expect(self.loc(".document")).to_have_count(1)
        expect(self.loc("#query")).to_be_focused()
        expect(self.loc(".document")).to_contain_text("验收资料 3")
        self.loc(".document summary").click()
        expect(self.loc(".document")).not_to_contain_text("仅供对话查阅")
        check(p.url.endswith("#knowledge"), "内部检索信息进入浏览器历史")
        check("仅供对话查阅" not in str(fetch(self.port, "/api/knowledge")), "公司资料被直接返回给看板")
        self.copy(self.loc('.document [data-action="copy"]'), "knowledge list --id k-0004")
        self.loc('[data-action="reset"]').press("Enter")
        expect(self.loc(".document")).to_have_count(12)
        expect(self.loc("#query")).to_have_value("")
        expect(self.loc("#query")).to_be_focused()
        self.navigate("drafts")
        expect(self.loc(".draft-row")).to_have_count(3)
        for n in (1, 0):
            choice = self.loc(".draft-choice").filter(has_text=f"验收文稿 {n}")
            choice.click()
            expect(choice).to_have_attribute("aria-pressed", "true")
            expect(self.loc("#draft-preview h2")).to_have_text(f"验收文稿 {n}")
            expect(self.loc("#draft-preview")).to_contain_text(f"第{n}组会议资料已收到。")
            expect(self.loc("#draft-preview")).not_to_contain_text("末尾私密段落")
        self.loc('[data-value="confirmed"]').click()
        expect(self.loc(".draft-row")).to_have_count(1)
        expect(self.loc(".draft-row")).to_contain_text("验收文稿 1")
        expect(self.loc(".draft-row")).not_to_contain_text("末尾私密段落")
        self.copy(self.loc('.draft-row [data-action="copy"]'), "draft list --draft-id d-0002")
        self.navigate("team")
        expect(self.loc(".person img")).to_have_count(11)
        self.loc(".person img").last.scroll_into_view_if_needed()
        p.wait_for_function("() => [...document.querySelectorAll('.person img')].every(i=>i.naturalWidth>0)")
        expect(self.loc(".skill-list .tag")).to_have_text(["已配置"] * 9)
        self.copy(self.loc('.person [data-action="copy"]').first, "chairman-office-team-lead.md", ENTRY)
        self.audit_checks()
        self.navigate("home")
        route = "**/api/overview"
        p.route(route, lambda handle: handle.abort())
        self.loc("#refresh").click()
        expect(self.loc("#problem")).to_contain_text("上次读取")
        expect(self.loc(".stat strong")).to_have_text(["2项", "2项", "1份", "2条"])
        p.unroute(route)
        self.loc("#problem button").click()
        self.ready("home")
        expect(self.loc("#problem")).not_to_be_visible()

    def long_lists(self, cli, home):
        # 只扩充验收目录中的虚构样本。用一份完整文件替换，避免后台刷新读到一半。
        day = dt.date.today()
        last = str(day + dt.timedelta(days=6))
        source = home / "data/agenda.json"
        data = json.loads(source.read_bytes())
        for n in range(57):
            data["schedule"].append({"date": str(day + dt.timedelta(days=2+n%4)), "time": "",
                                     "status": "planned", "title": f"例行安排{n}", "id": f"s-{100+n}"})
        data["schedule"].append({"id": "s-9999", "title": "第六十一项会议", "date": last, "status": "planned"})
        for n in range(18):
            data["todos"].append({"id": f"t-{100+n}", "title": f"跟进{n}", "status": "open",
                                  "due": str(day+dt.timedelta(days=2)), "priority": "normal"})
        data["todos"].append({"id": "t-9999", "title": "末页重要待办", "priority": "high", "due": last, "status": "open"})
        temp = home / "替换样本.json"
        temp.write_text(json.dumps(data), encoding="utf-8")
        temp.replace(source)
        self.loc("#refresh").click()
        expect(self.loc(".stat strong").nth(1)).to_have_text("21项")
        self.loc('[data-action="priority"]').click()
        expect(self.loc("#dialog .day").last).to_have_class("day busy")
        expect(self.loc("#dialog .todo-list")).to_contain_text("末页重要待办")
        self.page.keyboard.press("Escape")
        expect(self.loc("#dialog")).not_to_be_visible()
        self.loc('.stat[href*="view=todo"]').click()
        self.ready("agenda")
        expect(self.loc(".todo-row")).to_have_count(10)
        for _ in range(2):
            self.loc('.todos .pager button').last.click()
        expect(self.loc(".todo-row")).to_have_count(1)
        self.copy(self.loc('.todo-row [data-action="copy"]'), "todo list --id t-9999")
        self.loc('[data-action="todoFilter"][data-value="high"]').click()
        expect(self.loc(".todo-row")).to_have_count(2)
        expect(self.loc(".todo-list")).to_contain_text("末页重要待办")
        expect(self.loc(".todos .pager")).to_have_count(0)
        self.loc('[data-action="todoFilter"][data-value="all"]').click()
        expect(self.loc(".todos .pager")).to_contain_text("第 1 页")
        for _ in range(5):
            self.loc('.weekly .pager button').last.click()
        expect(self.loc(".week-rows a")).to_have_count(1)
        expect(self.loc(".week-rows")).to_contain_text("第六十一项会议")
        self.loc(".week-rows a").click()
        self.ready("agenda")
        expect(self.loc("#date")).to_have_value(last)
        expect(self.loc(".event")).to_contain_text("第六十一项会议")
        self.loc(".day").nth(2).click()
        expect(self.loc(".event")).to_have_count(10)
        self.loc('.daily .pager button').last.click()
        expect(self.loc(".event")).to_have_count(5)
        self.loc('[data-action="next"]').click()
        expect(self.loc("#date")).to_have_value(str(day+dt.timedelta(days=7)))
        expect(self.loc(".weekly .pager")).to_have_count(0)
        self.loc('[data-action="today"]').click()
        expect(self.loc("#date")).to_have_value(str(day))
        expect(self.loc(".weekly .pager")).to_contain_text("第 1 页")
        for _ in range(2):
            self.loc('.todos .pager button').last.click()
        cli("todo", "done", "t-9999")
        self.loc("#refresh").click()
        expect(self.loc(".todos .pager")).to_contain_text("第 2 页，共 2 页")
        expect(self.loc(".todo-row")).to_have_count(10)
        expect(self.loc(".todos")).not_to_contain_text("末页重要待办")
        intel = home / "批量情报.json"
        extra = [{"kind": "news", "title": f"要闻{n}", "source": "模拟来源", "impact": "high"} for n in range(16)]
        extra.append({"kind": "industry", "title": "末页行业记录", "source": "模拟来源", "impact": "low"})
        intel.write_text(json.dumps(extra), encoding="utf-8")
        cli("intel", "add", "--file", str(intel))
        cli("intel", "quote", "--name", "待核对行情", "--value", "100", "--unit", "元", "--source", "模拟来源", "--asof", last)
        self.navigate("intel")
        expect(self.loc(".story")).to_have_count(10)
        self.loc(".stories .pager button").last.click()
        expect(self.loc(".story")).to_have_count(9)
        self.loc('[data-value="industry"]').click()
        expect(self.loc(".story")).to_have_count(2)
        expect(self.loc(".stories")).to_contain_text("末页行业记录")
        expect(self.loc(".quote").filter(has_text="待核对行情")).to_contain_text("日期在未来，请核对")
        expect(self.loc(".quote").filter(has_text="虚构行情")).to_contain_text("较上一笔计算")
        for n in range(8):
            cli("draft", "create", "--target", f"其他文稿{n}", "--text", "验收用")
        self.navigate("drafts")
        self.loc(".drafts .pager button").last.click()
        expect(self.loc(".draft-row")).to_have_count(1)
        self.loc('[data-value="confirmed"]').click()
        expect(self.loc(".draft-row")).to_contain_text("验收文稿 1")
        print("通过长列表筛选、跨周计数、末页记录办理和刷新后页码恢复检查", flush=True)

    def widths(self, widths):
        for width in widths:
            self.page.set_viewport_size({"width": width, "height": 820})
            menu = self.loc(".hamburger")
            if width <= 390:
                expect(menu).to_be_visible()
            if menu.is_visible():
                menu.press("Enter")
                expect(menu).to_have_attribute("aria-expanded", "true")
                help_button = self.loc('#rail [data-action="help"]')
                help_button.focus()
                expect(help_button).to_be_focused()
                help_button.press("Enter")
                expect(self.loc("#dialog")).to_be_visible()
                self.page.keyboard.press("Escape")
                expect(self.loc("#dialog")).not_to_be_visible()
                expect(menu).to_have_attribute("aria-expanded", "false")
                expect(menu).to_be_focused()
            for key in PAGES:
                self.navigate(key)
                if key == "home":
                    self.cockpit_layout()
                    self.check_header(width)
                size = self.page.evaluate("() => document.documentElement.scrollWidth")
                check(size <= width + 1, f"{PAGES[key]}在 {width} 像素宽时溢出至 {size} 像素")
                buttons = self.loc('main button, #navigation a, #navigation button, #top button').evaluate_all("""buttons => buttons.map(
                    b=>b.getAttribute('aria-label')||b.textContent||'').filter(s=>!s.trim()||/[A-Za-z]/.test(s))""")
                check(not buttons, f"{PAGES[key]}存在未命名或未中文化的按钮 {buttons}")
            print(f"通过 {width} 像素宽度下的九页导航和布局检查", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=PROJECT, help="源码或已校验的解压包目录")
    parser.add_argument("--preview", type=int, help="另行只读检查正在运行的本机预览端口")
    parser.add_argument("--chromium", type=Path, help="指定测试版浏览器程序")
    parser.add_argument("--engine", action="append", choices=("chromium", "webkit"))
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    scratch = PROJECT / ".local-check"
    scratch.mkdir(exist_ok=True)
    expect.set_options(timeout=20000)
    with sync_playwright() as pw:
        for engine in args.engine or ["chromium", "webkit"]:
            print(f"开始验收 {engine}", flush=True)
            opts = {"executable_path": str(args.chromium)} if engine == "chromium" and args.chromium else {}
            browser = getattr(pw, engine).launch(headless=True, **opts)
            try:
                with tempfile.TemporaryDirectory(prefix="看板验收 ", dir=scratch) as tmp:
                    home = Path(tmp)
                    with service(root, home) as (port, cli):
                        board = Dashboard(browser, port)
                        board.long_page()
                        board.first_run()
                        seed(cli, home)
                        board.long_page(samples=True)
                        board.with_samples()
                        board.long_lists(cli, home)
                        board.widths((320, 390, 820, 1024, 1440))
                        board.finish()
                if args.preview:
                    health = fetch(args.preview, "/health")
                    check(health.get("app") == "boss-station" and health.get("local_only"), "预览服务身份不符")
                    if (root / "build.txt").is_file():
                        check(health.get("build") == (root / "build.txt").read_text("utf8").strip(), "预览与客户包不同版")
                    check(fetch(args.preview, "/api/team").get("preview"), "只允许连接独立预览")
                    board = Dashboard(browser, args.preview)
                    board.layout_switch()
                    board.widths((1280,))
                    board.finish()
                    print("预览验收通过", health["build"], flush=True)
            finally:
                browser.close()
            print(f"{engine} 验收通过", flush=True)


if __name__ == "__main__":
    main()
