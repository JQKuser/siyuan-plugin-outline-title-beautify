import { Plugin, Setting, fetchSyncPost } from "siyuan";

type TLevel = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
type TMode = "batch" | "level";

const LEVELS: TLevel[] = ["h1", "h2", "h3", "h4", "h5", "h6"];

const WEIGHT_OPTIONS: Array<[string, string]> = [
    ["", "跟随主题"],
    ["100", "100 极细"],
    ["200", "200 细"],
    ["300", "300 较细"],
    ["400", "400 常规"],
    ["500", "500 中等"],
    ["600", "600 半粗"],
    ["700", "700 粗体"],
    ["800", "800 特粗"],
    ["900", "900 极粗"],
];

const STORAGE_NAME = "settings.json";
const STYLE_ID = "outline-title-beautify-style";
const LEGACY_STYLE_ID = "outline-bold-title-style";
const NUM_ATTR = "data-otb-num";
const LVL_ATTR = "data-otb-lv";
const LVL_CLASS = "otb-lv-tag";
const TOPBAR_ID = "outline-title-beautify";

/** 序号刷新的防抖参数：连续触发时按“静默 300ms 后执行”合并，最长等待 1.2s 必执行一次 */
const NUM_DEBOUNCE_QUIET = 300;
const NUM_DEBOUNCE_MAX_WAIT = 1200;

/** 顶栏图标：左侧一个 H，右侧三条递减横线，表示“标题层级” */
const TOPBAR_ICON = '<svg viewBox="0 0 32 32">'
    + '<path d="M6 8h7M9.5 8v16M6 24h7M19 11h7M19 17.5h5.5M19 24h3.5" '
    + 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

/** 设置面板自身的样式（与用户配置无关，始终注入，避免依赖打包出的 index.css） */
const PANEL_CSS = `
.otb-groups { width: 100%; }
.otb-line { display: flex; align-items: center; gap: 6px; padding: 2px 0; flex-wrap: wrap; }
.otb-line--inline { justify-content: flex-end; }
.otb-modes { display: flex; gap: 8px; margin: 3px 0 6px; }
.otb-mode { display: flex; align-items: center; gap: 5px; font-size: 12px; line-height: 20px;
  padding: 3px 10px; border: 1px solid var(--b3-border-color); border-radius: 14px;
  cursor: pointer; user-select: none; white-space: nowrap; }
.otb-mode input { display: none; }
.otb-mode--on { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest, rgba(53, 117, 240, .08)); }
.otb-hint { margin: 2px 0 5px; font-size: 11px; line-height: 1.55; opacity: .65; }
.otb-level { flex: 0 0 28px; font-size: 12px; }
.otb-name { flex: 0 0 auto; font-size: 12px; }
.otb-field { width: 66px; min-width: 66px; height: 26px; padding: 0 6px; font-size: 12px; }
.otb-head { padding: 0 0 1px; font-size: 11px; opacity: .55; }
.otb-head .otb-col { flex: 0 0 66px; }
.otb-head .otb-col--color { flex: 0 0 38px; }
.otb-head .otb-col--weight { flex: 0 0 auto; margin-right: 34px; }
.otb-weight { height: 26px; padding: 0 4px; font-size: 12px; }
.otb-color { width: 38px; height: 26px; padding: 0 2px; border: 1px solid var(--b3-border-color);
  border-radius: 4px; background: transparent; cursor: pointer; }
.otb-color--unset { opacity: .45; }
.otb-clear { min-height: 24px; padding: 0 6px; font-size: 12px; line-height: 24px; }
.otb-off { opacity: .32; filter: saturate(.3); pointer-events: none; }
.otb-inline { display: flex; align-items: center; gap: 6px; }
.otb-tb-off { opacity: .45; }
.otb-share-status { font-size: 11px; opacity: .7; }
.otb-share-status--bad { color: var(--b3-theme-error, #d23f31); opacity: 1; }
.otb-json-mask { position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center;
  justify-content: center; background: rgba(0, 0, 0, .45); }
.otb-json-box { display: flex; flex-direction: column; gap: 8px; width: min(680px, 92vw);
  padding: 14px; border: 1px solid var(--b3-border-color); border-radius: 8px;
  background: var(--b3-theme-background); box-shadow: 0 10px 32px rgba(0, 0, 0, .3); }
.otb-json-title { font-size: 13px; font-weight: 600; }
.otb-json-hint { font-size: 11px; line-height: 1.55; opacity: .65; }
.otb-json-area { width: 100%; height: 300px; padding: 8px; resize: vertical; font-size: 12px;
  line-height: 1.5; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: var(--b3-theme-on-surface); background: var(--b3-theme-surface);
  border: 1px solid var(--b3-border-color); border-radius: 4px; box-sizing: border-box; }
.otb-json-msg { min-height: 16px; font-size: 12px; color: var(--b3-theme-error, #d23f31); }
.otb-json-actions { display: flex; justify-content: flex-end; gap: 8px; }
`;

interface IHeadingStyle {
    /** 正文中标题的字号，可填 24 / 24px；留空表示跟随主题 */
    size: string;
    /** 侧边大纲标题的字号；留空表示跟随主题 */
    outlineSize: string;
    /** 颜色 #rrggbb；留空表示跟随主题 */
    color: string;
    /** 字重 400~800；留空表示跟随主题 */
    weight: string;
}

type TStyleSet = Record<TLevel, IHeadingStyle>;

interface INumberConfig {
    /** 章节序号总开关 */
    enabled: boolean;
    /** 序号位置 */
    position: "before" | "after";
    /** 层级分隔符 */
    separator: string;
    /** 正文区域序号的颜色，留空跟随正文标题颜色 */
    color: string;
    /** 正文区域序号的字号，留空跟随正文标题字号 */
    size: string;
    /** 大纲区域序号的颜色，留空跟随大纲标题颜色 */
    outlineColor: string;
    /** 大纲区域序号的字号，留空跟随大纲标题字号 */
    outlineSize: string;
}

/** 字体设置：暂时停用（面板未开放），保留字段以便以后按需恢复 */
interface IFontConfig {
    bodyFamily: string;
    bodySize: string;
    headingFamily: string;
}

interface IOutlineGlobalConfig {
    /** 批量模式：大纲全局单色 */
    enabled: boolean;
    /** 只作用于 h1、h2 */
    onlyH12: boolean;
    weight: string;
    color: string;
}

interface IPluginConfig {
    enabled: boolean;
    /** batch = 批量模式（大纲全局单色）；level = 单独层级模式（H1–H6），两者互斥 */
    mode: TMode;
    /** 一套配置：颜色、字重正文与大纲共用；字号分 size（正文标题）与 outlineSize（大纲） */
    body: TStyleSet;
    outlineGlobal: IOutlineGlobalConfig;
    font: IFontConfig;
    number: INumberConfig;
    /** 正文标题前标出 [H1]–[H6] 级别（仅正文区域，不改原文） */
    levelTag: boolean;
    /** 顶栏快捷按钮 */
    topBar: boolean;
}

const emptyStyle = (): IHeadingStyle => ({size: "", outlineSize: "", color: "", weight: ""});

const emptySet = (): TStyleSet => ({
    h1: emptyStyle(),
    h2: emptyStyle(),
    h3: emptyStyle(),
    h4: emptyStyle(),
    h5: emptyStyle(),
    h6: emptyStyle(),
});

const DEFAULT_CONFIG: IPluginConfig = {
    enabled: true,
    mode: "level",
    body: emptySet(),
    outlineGlobal: {
        enabled: false,
        onlyH12: false,
        weight: "",
        color: "#d23f31",
    },
    font: {
        bodyFamily: "",
        bodySize: "",
        headingFamily: "",
    },
    number: {
        enabled: false,
        position: "before",
        separator: ".",
        color: "",
        size: "",
        outlineColor: "",
        outlineSize: "",
    },
    levelTag: false,
    topBar: true,
};

const cloneConfig = (config: IPluginConfig): IPluginConfig => JSON.parse(JSON.stringify(config)) as IPluginConfig;

/** 字号输入清洗：只保留数字和一个小数点（如 22、18.5），过滤掉字母、单位、空格和多余符号 */
const onlySizeDigits = (value: any): string => {
    const text = typeof value === "string" ? value.trim() : "";
    let out = "";
    let hasDot = false;
    for (const ch of text) {
        if (ch >= "0" && ch <= "9") {
            out += ch;
        } else if (ch === "." && !hasDot) {
            hasDot = true;
            out += ch;
        }
    }
    if (!out) {
        return "";
    }
    if (out.startsWith(".")) {
        out = `0${out}`;
    }
    out = out.replace(/^0+(?=\d)/, "");
    out = out.slice(0, 5).replace(/\.$/, "");
    // 0 和只有小数点这类值会让标题直接消失，按“留空”处理
    return out === "0" ? "" : out;
};

/** 纯数字自动补 px；常见的尺寸单位原样使用；其它脏数据一律丢弃，避免写进样式表 */
const normalizeSize = (value: string): string => {
    const text = (value ?? "").trim();
    if (!text) {
        return "";
    }
    if (/^\d+(\.\d+)?$/.test(text)) {
        return `${text}px`;
    }
    if (/^\d+(\.\d+)?(px|em|rem|pt|%|vh|vw)$/i.test(text)) {
        return text;
    }
    return "";
};

// ── 配置分享（JSON 复制 / 粘贴校验）──────────────────────────
/** 分享配置的格式版本；将来字段变动时递增，旧版插件会拒绝更高的版本 */
const SHARE_SCHEMA = 1;
const COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const SIZE_RE = /^\d{1,3}(\.\d+)?$/;
const WEIGHT_RE = /^[1-9]00$/;

const isPlainObject = (value: any): boolean =>
    !!value && typeof value === "object" && !Array.isArray(value);

/** 校验颜色：留空 = 跟随主题，返回 ""；合法则统一成 6 位小写 #rrggbb；否则 null */
const pickColor = (value: any): string | null => {
    if (typeof value !== "string") {
        return null;
    }
    const text = value.trim();
    if (!text) {
        return "";
    }
    if (!COLOR_RE.test(text)) {
        return null;
    }
    // #abc → #aabbcc：面板取色框只认 6 位，统一展开后预览和实际样式才一致
    const lower = text.toLowerCase();
    if (lower.length === 4) {
        return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
    }
    return lower;
};

/** 校验字号：留空 ok，否则必须是 6~120 之间的数字（不带单位），返回纯数字串 */
const pickSize = (value: any): string | null | undefined => {
    if (value === undefined) {
        return undefined;
    }
    if (typeof value !== "string") {
        return null;
    }
    const text = value.trim();
    if (!text) {
        return "";
    }
    if (!SIZE_RE.test(text)) {
        return null;
    }
    const num = Number(text);
    if (!Number.isFinite(num) || num < 6 || num > 120) {
        return null;
    }
    return text;
};

/** 校验字重：留空 ok，否则 100~900 的整百数，返回字符串 */
const pickWeight = (value: any): string | null | undefined => {
    if (value === undefined) {
        return undefined;
    }
    const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : null;
    if (text === null) {
        return null;
    }
    if (!text) {
        return "";
    }
    return WEIGHT_RE.test(text) ? text : null;
};

type TShareResult = {
    ok: boolean;
    /** 校验失败时的中文提示 */
    message?: string;
    /** 校验通过但和当前配置一模一样 */
    unchanged?: boolean;
    /** 校验通过后的新配置 */
    config?: IPluginConfig;
    mode?: "full" | "colors";
};

export default class OutlineTitleBeautify extends Plugin {
    private config: IPluginConfig = cloneConfig(DEFAULT_CONFIG);
    private styleEl: HTMLStyleElement | null = null;

    /** 面板控件的“回填”回调，重置或跨端更新配置后调用 */
    private refreshers: Array<() => void> = [];

    /** 互斥模式的两个可选区域 */
    private modeRadios: Array<{ value: TMode; el: HTMLElement; input: HTMLInputElement }> = [];
    private batchBlockEl: HTMLElement | null = null;
    private levelBlockEl: HTMLElement | null = null;
    private numberBlockEl: HTMLElement | null = null;
    private topBarBtn: HTMLElement | null = null;

    private observer: MutationObserver | null = null;
    private numberTimer: number | null = null;
    /** 本轮防抖第一次被请求的时间，用于最长等待兜底 */
    private numberPendingSince = 0;
    /** 每次真正刷新递增，用来丢弃过期（已被更新请求取代）的异步结果 */
    private numberSeq = 0;
    private retryTimer: number | null = null;
    private applyingNumbers = false;

    async onload() {
        await this.loadConfig();
        this.initSetting();
        this.applyStyle();
        this.syncTopBar();

        this.eventBus.on("switch-protyle", this.onDocChanged);
        this.eventBus.on("loaded-protyle-static", this.onDocChanged);
        this.eventBus.on("loaded-protyle-dynamic", this.onDocChanged);
        this.eventBus.on("ws-main", this.onWsMain);
    }

    onLayoutReady() {
        this.attachObserver();
        this.requestNumbers();
        // 顶栏在布局就绪后再兜底注册一次（插件加载早期可能拿不到顶栏容器）
        this.syncTopBar();
    }

    onunload() {
        this.eventBus.off("switch-protyle", this.onDocChanged);
        this.eventBus.off("loaded-protyle-static", this.onDocChanged);
        this.eventBus.off("loaded-protyle-dynamic", this.onDocChanged);
        this.eventBus.off("ws-main", this.onWsMain);

        this.observer?.disconnect();
        this.observer = null;

        if (this.numberTimer !== null) {
            window.clearTimeout(this.numberTimer);
            this.numberTimer = null;
        }
        this.numberPendingSince = 0;
        if (this.retryTimer !== null) {
            window.clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }

        this.destroyTopBar();
        this.clearNumbers();
        this.clearLevelTags();
        this.removeStyle();
    }

    async onDataChanged() {
        await this.loadConfig();
        this.refreshers.forEach((refresh) => refresh());
        this.applyVisibility();
        this.applyStyle();
        this.syncTopBar();
    }

    // ── 配置读写 ──────────────────────────────────────────────

    private async loadConfig() {
        let next = cloneConfig(DEFAULT_CONFIG);
        try {
            const saved = await this.loadData(STORAGE_NAME);
            next = this.normalizeConfig(saved);
        } catch (error) {
            console.warn("outline-title-beautify: 读取配置失败", error);
        }
        // 就地写入，保持面板控件持有的对象引用仍然有效
        this.assignConfig(next);
    }

    private assignConfig(next: IPluginConfig) {
        this.config.enabled = next.enabled;
        this.config.mode = next.mode;
        this.config.topBar = next.topBar;
        LEVELS.forEach((level) => {
            Object.assign(this.config.body[level], next.body[level]);
        });
        Object.assign(this.config.outlineGlobal, next.outlineGlobal);
        Object.assign(this.config.font, next.font);
        Object.assign(this.config.number, next.number);
        this.config.levelTag = next.levelTag;
    }

    private normalizeConfig(saved: any): IPluginConfig {
        const base = cloneConfig(DEFAULT_CONFIG);
        if (!saved || typeof saved !== "object") {
            return base;
        }

        const config: IPluginConfig = {
            enabled: typeof saved.enabled === "boolean" ? saved.enabled : base.enabled,
            mode: saved.mode === "batch" || saved.mode === "level" ? saved.mode : base.mode,
            body: this.normalizeSet(saved.body, base.body),
            outlineGlobal: {...base.outlineGlobal, ...(saved.outlineGlobal ?? {})},
            font: {...base.font, ...(saved.font ?? {})},
            number: {...base.number, ...(saved.number ?? {})},
            levelTag: typeof saved.levelTag === "boolean" ? saved.levelTag : base.levelTag,
            topBar: typeof saved.topBar === "boolean" ? saved.topBar : base.topBar,
        };

        // v1.3.x 及更早是“正文 / 大纲两套配置 + 同步开关”，现在合并成一套：
        // 颜色、字重共用，字号拆成“正文标题字号 size”和“大纲字号 outlineSize”。
        // 旧配置搬过来时按当时实际生效的样子还原，避免升级后大纲字号突然掉回主题默认。
        if (saved.outline || saved.syncStyle !== undefined) {
            const legacySync = saved.syncStyle !== false;
            LEVELS.forEach((level) => {
                const style = config.body[level];
                if (style.outlineSize) {
                    return;
                }
                if (!legacySync) {
                    const legacySize = saved.outline?.[level]?.size;
                    style.outlineSize = typeof legacySize === "string" ? legacySize : "";
                    return;
                }
                style.outlineSize = style.size;
            });
        }

        // v1.3.x 的序号只有一套颜色/字号，现在按区域拆成两套；旧值同时写进两边，升级后视觉不变
        if (saved.number && typeof saved.number === "object"
            && saved.number.outlineColor === undefined && saved.number.outlineSize === undefined) {
            config.number.outlineColor = config.number.color;
            config.number.outlineSize = config.number.size;
        }

        // v1.0.x 旧配置迁移：onlyH12 / customColor / weight / color
        // 旧版本的 enabled 是“大纲加粗”开关，映射到大纲全局单色的开关，而不是插件总开关
        if (!saved.outlineGlobal && (saved.onlyH12 !== undefined || saved.customColor !== undefined)) {
            config.outlineGlobal = {
                enabled: saved.enabled === true,
                onlyH12: Boolean(saved.onlyH12),
                weight: typeof saved.weight === "string" ? saved.weight : "",
                color: saved.customColor ? String(saved.color ?? "") : "",
            };
            if (saved.mode === undefined && config.outlineGlobal.enabled) {
                config.mode = "batch";
            }
        }

        if (config.number.position !== "before" && config.number.position !== "after") {
            config.number.position = "before";
        }
        if (!config.number.separator) {
            config.number.separator = ".";
        }
        return config;
    }

    private normalizeSet(saved: any, fallback: TStyleSet): TStyleSet {
        const result = emptySet();
        LEVELS.forEach((level) => {
            const style = saved?.[level];
            if (style && typeof style === "object") {
                result[level] = {
                    size: typeof style.size === "string" ? style.size : "",
                    outlineSize: typeof style.outlineSize === "string" ? style.outlineSize : "",
                    color: typeof style.color === "string" ? style.color : "",
                    weight: typeof style.weight === "string" ? style.weight : "",
                };
            } else {
                result[level] = {...fallback[level]};
            }
        });
        return result;
    }

    private async saveConfig() {
        try {
            await this.saveData(STORAGE_NAME, this.config);
        } catch (error) {
            console.warn("outline-title-beautify: 保存配置失败", error);
        }
    }

    private async persist() {
        this.applyStyle();
        await this.saveConfig();
    }

    // ── 面板控件 ──────────────────────────────────────────────

    private buildSwitch(getValue: () => boolean, onChange: (value: boolean) => void): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.className = "b3-switch fn__flex-center";
        input.checked = getValue();
        input.addEventListener("change", () => {
            onChange(input.checked);
        });
        this.refreshers.push(() => {
            input.checked = getValue();
        });
        return input;
    }

    private buildWeightSelect(style: {weight: string}): HTMLSelectElement {
        const select = document.createElement("select");
        select.className = "b3-select otb-weight";
        WEIGHT_OPTIONS.forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            select.appendChild(option);
        });
        select.value = style.weight;
        select.addEventListener("change", () => {
            style.weight = select.value;
            void this.persist();
        });
        this.refreshers.push(() => {
            select.value = style.weight;
        });
        return select;
    }

    /**
     * 字号输入框：只收数字（可带一位小数点），单位固定 px，避免用户填出 22px / 1.2em / abc 这类乱七八糟的值。
     * 输入时即时过滤，粘贴、输入法、拖拽进来都一样会被清洗。
     */
    private buildSizeInput(style: any, key = "size", placeholder = "字号"): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "text";
        input.inputMode = "decimal";
        input.autocomplete = "off";
        input.className = "b3-text-field otb-field";
        input.placeholder = placeholder;
        input.title = "只填数字，单位是 px，例如 22；留空表示跟随主题";
        input.value = onlySizeDigits(style[key]);
        input.maxLength = 5;
        const cleanup = (persist: boolean) => {
            const next = onlySizeDigits(input.value);
            if (input.value !== next) {
                input.value = next;
            }
            style[key] = next;
            if (persist) {
                void this.persist();
            }
        };
        input.addEventListener("input", () => cleanup(false));
        input.addEventListener("change", () => cleanup(true));
        this.refreshers.push(() => {
            input.value = onlySizeDigits(style[key]);
        });
        return input;
    }

    private buildColorInput(style: any, fallback = "#d23f31", key = "color"): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "color";
        input.className = "otb-color";
        input.value = style[key] || fallback;
        input.title = "点击选择颜色；点“默认”恢复跟随主题";
        const sync = () => {
            input.value = style[key] || fallback;
            input.classList.toggle("otb-color--unset", !style[key]);
        };
        sync();
        input.addEventListener("input", () => {
            style[key] = input.value;
            input.classList.remove("otb-color--unset");
            void this.persist();
        });
        this.refreshers.push(sync);
        return input;
    }

    private buildClearButton(style: any, title: string, keys: string[]): HTMLButtonElement {
        const button = document.createElement("button");
        button.className = "b3-button b3-button--text otb-clear";
        button.textContent = "默认";
        button.title = title;
        button.addEventListener("click", () => {
            keys.forEach((key) => {
                style[key] = "";
            });
            this.refreshers.forEach((refresh) => refresh());
            void this.persist();
        });
        return button;
    }

    /** 一行标题配置：H1 | 正文区域字号 | 大纲区域字号 | 颜色 | 字重 | 默认 */
    private buildLevelLine(level: TLevel, style: IHeadingStyle): HTMLElement {
        const line = document.createElement("div");
        line.className = "otb-line";

        const label = document.createElement("span");
        label.className = "otb-level";
        label.textContent = level.toUpperCase();

        line.append(
            label,
            this.buildSizeInput(style, "size", "正文区域"),
            this.buildSizeInput(style, "outlineSize", "大纲区域"),
            this.buildColorInput(style),
            this.buildWeightSelect(style),
            this.buildClearButton(style, "清空本级的字号、颜色、字重，恢复跟随主题", ["size", "outlineSize", "color", "weight"]),
        );
        return line;
    }

    /** 表头：说明两个字号输入框分别对应正文区域和大纲区域 */
    private buildLevelHeader(): HTMLElement {
        const head = document.createElement("div");
        head.className = "otb-line otb-head";
        [
            ["", "otb-level"],
            ["正文区域", "otb-col"],
            ["大纲区域", "otb-col"],
            ["颜色", "otb-col otb-col--color"],
            ["字重", "otb-col otb-col--weight"],
        ].forEach(([text, cls]) => {
            const cell = document.createElement("span");
            cell.className = cls;
            cell.textContent = text;
            head.appendChild(cell);
        });
        return head;
    }

    private buildHint(text: string): HTMLElement {
        const element = document.createElement("div");
        element.className = "otb-hint";
        element.textContent = text;
        return element;
    }

    private buildNumberPositionSelect(): HTMLSelectElement {
        const select = document.createElement("select");
        select.className = "b3-select otb-weight";
        [
            ["before", "标题文字前"],
            ["after", "标题文字后"],
        ].forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            select.appendChild(option);
        });
        select.value = this.config.number.position;
        select.addEventListener("change", () => {
            this.config.number.position = select.value === "after" ? "after" : "before";
            void this.persist();
        });
        this.refreshers.push(() => {
            select.value = this.config.number.position;
        });
        return select;
    }

    private buildSeparatorInput(): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "b3-text-field otb-field";
        input.placeholder = ".";
        input.maxLength = 3;
        input.title = "层级分隔符：. 生成 1.1，- 生成 1-1";
        input.value = this.config.number.separator;
        input.addEventListener("change", () => {
            this.config.number.separator = input.value.trim() || ".";
            // persist 内部会 applyStyle，进而重算序号，改完分隔符立即生效
            void this.persist();
        });
        this.refreshers.push(() => {
            input.value = this.config.number.separator;
        });
        return input;
    }

    // ── 互斥模式 ──────────────────────────────────────────────

    /** 两个胶囊单选：批量模式 / 单独层级模式 */
    private buildModeRadios(): HTMLElement {
        const row = document.createElement("div");
        row.className = "otb-modes";
        this.modeRadios = [];

        const options: Array<[TMode, string]> = [
            ["batch", "批量模式（大纲全局单色）"],
            ["level", "单独层级模式（H1–H6）"],
        ];
        options.forEach(([value, label]) => {
            const item = document.createElement("label");
            item.className = "otb-mode";
            const input = document.createElement("input");
            input.type = "radio";
            input.name = "otb-mode";
            input.value = value;
            const text = document.createElement("span");
            text.textContent = label;
            item.append(input, text);
            input.addEventListener("change", () => {
                if (!input.checked) {
                    return;
                }
                this.config.mode = value;
                this.applyVisibility();
                void this.persist();
            });
            row.appendChild(item);
            this.modeRadios.push({value, el: item, input});
        });

        this.refreshers.push(() => {
            this.modeRadios.forEach(({value, el, input}) => {
                const on = this.config.mode === value;
                input.checked = on;
                el.classList.toggle("otb-mode--on", on);
            });
        });
        return row;
    }

    /** 批量模式的一行参数：启用 | 仅 H1/H2 | 字重 | 颜色 */
    private buildBatchBlock(): HTMLElement {
        const block = document.createElement("div");
        block.append(
            this.buildHint("批量模式只给侧边大纲统一上色与字重，不改正文标题。"
                + "字重依赖当前字体：不少字体只有 400 和 700，选 500 / 600 / 800 可能看不出变化。"),
        );
        const line = document.createElement("div");
        line.className = "otb-line";
        line.append(
            this.buildLabel("启用"),
            this.buildSwitch(() => this.config.outlineGlobal.enabled, (value) => {
                this.config.outlineGlobal.enabled = value;
                void this.persist();
            }),
            this.buildLabel("仅 H1/H2"),
            this.buildSwitch(() => this.config.outlineGlobal.onlyH12, (value) => {
                this.config.outlineGlobal.onlyH12 = value;
                void this.persist();
            }),
            this.buildLabel("字重"),
            this.buildWeightSelect(this.config.outlineGlobal),
            this.buildColorInput(this.config.outlineGlobal),
            this.buildClearButton(this.config.outlineGlobal, "清空大纲全局颜色，恢复跟随主题", ["color"]),
        );
        block.appendChild(line);
        this.batchBlockEl = block;
        return block;
    }

    private buildLabel(text: string): HTMLElement {
        const label = document.createElement("span");
        label.className = "otb-name";
        label.textContent = text;
        return label;
    }

    // ── 配置分享：复制 / 粘贴 JSON ────────────────────────────

    /** 按当前配置生成可分享的 JSON：full = 全部设置，colors = 只有颜色 */
    private buildShareJson(mode: "full" | "colors"): string {
        const config = this.config;
        const headings: Record<string, any> = {};
        LEVELS.forEach((level) => {
            const style = config.body[level];
            if (!style) {
                return;
            }
            if (mode === "colors") {
                // 配色包的范围：颜色 + 字号（正文区域 / 大纲区域），不带任何开关
                const item: any = {};
                if (style.color) {
                    item.color = style.color;
                }
                if (style.size) {
                    item.size = style.size;
                }
                if (style.outlineSize) {
                    item.outlineSize = style.outlineSize;
                }
                if (Object.keys(item).length > 0) {
                    headings[level] = item;
                }
                return;
            }
            headings[level] = {
                size: style.size,
                outlineSize: style.outlineSize,
                color: style.color,
                weight: style.weight,
            };
        });

        if (mode === "colors") {
            const payload: any = {schema: SHARE_SCHEMA, type: "colors", headings};
            if (config.outlineGlobal.color) {
                payload.outline = {color: config.outlineGlobal.color};
            }
            const number: any = {};
            if (config.number.color) {
                number.color = config.number.color;
            }
            if (config.number.size) {
                number.size = config.number.size;
            }
            if (config.number.outlineColor) {
                number.outlineColor = config.number.outlineColor;
            }
            if (config.number.outlineSize) {
                number.outlineSize = config.number.outlineSize;
            }
            if (Object.keys(number).length > 0) {
                payload.number = number;
            }
            return JSON.stringify(payload, null, 2);
        }

        return JSON.stringify({
            schema: SHARE_SCHEMA,
            type: "full",
            headings,
            outline: {...config.outlineGlobal},
            number: {...config.number},
            levelTag: config.levelTag,
            topBar: config.topBar,
        }, null, 2);
    }

    /**
     * 解析并校验粘贴进来的 JSON，全部通过才返回新配置；
     * 任何一处不合法都整体拒绝（不做半套生效），保证不会把面板改成四不像。
     */
    private parseShareJson(text: string): TShareResult {
        let data: any;
        try {
            data = JSON.parse(text);
        } catch (error) {
            return {ok: false, message: "JSON 格式有误：括号、引号或逗号不完整，请检查后重试。"};
        }
        if (!isPlainObject(data)) {
            return {ok: false, message: "内容必须是一个 JSON 对象（以 { 开头、以 } 结尾）。"};
        }

        if (data.schema !== undefined) {
            const raw = typeof data.schema === "number" ? data.schema : parseInt(String(data.schema).split("/").pop() ?? "", 10);
            if (!Number.isFinite(raw)) {
                return {ok: false, message: "无法识别配置版本（schema 字段）。"};
            }
            if (raw > SHARE_SCHEMA) {
                return {ok: false, message: `这份配置来自更新的插件版本（schema ${raw}），当前版本用不了。`};
            }
        }

        let type = data.type;
        if (type === undefined) {
            type = "full";
        }
        if (type !== "full" && type !== "colors") {
            return {ok: false, message: `不认识的配置类型「${String(type)}」，只支持 full 或 colors。`};
        }

        // 常见写错字段名的照应提示：不然后面所有字段都被忽略，还会误报“已应用”
        if (data.heading !== undefined && data.headings === undefined) {
            return {ok: false, message: "标题各级的字段名是 headings（复数），不是 heading。写法：\"headings\": {\"h1\": {\"color\": \"#333333\"}}。"};
        }
        if (data.serial !== undefined && data.number === undefined) {
            return {ok: false, message: "章节序号的字段名是 number，不是 serial。写法：\"number\": {\"enabled\": true}。"};
        }
        if (data.showLevelTag !== undefined && data.levelTag === undefined) {
            return {ok: false, message: "标题级别标记的字段名是 levelTag（布尔值，写在最外层），不是 showLevelTag。"};
        }
        if (data.schemaVersion !== undefined && data.schema === undefined) {
            return {ok: false, message: "版本字段名是 schema（值为 1），不是 schemaVersion。"};
        }

        const next = cloneConfig(this.config);

        // 标题各级
        if (data.headings !== undefined) {
            if (!isPlainObject(data.headings)) {
                return {ok: false, message: "headings 必须是一个对象，例如 { \"h1\": { ... } }。"};
            }
            for (const level of LEVELS) {
                const raw = data.headings[level];
                if (raw === undefined) {
                    continue;
                }
                if (!isPlainObject(raw)) {
                    return {ok: false, message: `headings.${level} 必须是一个对象。`};
                }
                const style = next.body[level];
                if (raw.color !== undefined) {
                    const color = pickColor(raw.color);
                    if (color === null) {
                        return {ok: false, message: `headings.${level}.color 不是合法颜色（要写成 #rrggbb）。`};
                    }
                    style.color = color;
                }
                if (raw.size !== undefined) {
                    const size = pickSize(raw.size);
                    if (size === null || size === undefined) {
                        return {ok: false, message: `headings.${level}.size 必须是 6~120 的数字（不带 px）。`};
                    }
                    style.size = size;
                }
                if (raw.outlineSize !== undefined) {
                    const size = pickSize(raw.outlineSize);
                    if (size === null || size === undefined) {
                        return {ok: false, message: `headings.${level}.outlineSize 必须是 6~120 的数字（不带 px）。`};
                    }
                    style.outlineSize = size;
                }
                // 配色包只到字号为止：字重、开关一律不认
                if (type === "colors") {
                    continue;
                }
                if (raw.weight !== undefined) {
                    const weight = pickWeight(raw.weight);
                    if (weight === null || weight === undefined) {
                        return {ok: false, message: `headings.${level}.weight 只能是 100~900 的整百数，或留空。`};
                    }
                    style.weight = weight;
                }
            }
        }

        // 大纲全局单色
        if (data.outline !== undefined) {
            if (!isPlainObject(data.outline)) {
                return {ok: false, message: "outline 必须是一个对象。"};
            }
            if (data.outline.color !== undefined) {
                const color = pickColor(data.outline.color);
                if (color === null) {
                    return {ok: false, message: "outline.color 不是合法颜色（要写成 #rrggbb）。"};
                }
                next.outlineGlobal.color = color;
            }
            if (type === "full") {
                if (data.outline.enabled !== undefined) {
                    if (typeof data.outline.enabled !== "boolean") {
                        return {ok: false, message: "outline.enabled 只能是 true 或 false。"};
                    }
                    next.outlineGlobal.enabled = data.outline.enabled;
                }
                if (data.outline.onlyH12 !== undefined) {
                    if (typeof data.outline.onlyH12 !== "boolean") {
                        return {ok: false, message: "outline.onlyH12 只能是 true 或 false。"};
                    }
                    next.outlineGlobal.onlyH12 = data.outline.onlyH12;
                }
                if (data.outline.weight !== undefined) {
                    const weight = pickWeight(data.outline.weight);
                    if (weight === null || weight === undefined) {
                        return {ok: false, message: "outline.weight 只能是 100~900 的整百数，或留空。"};
                    }
                    next.outlineGlobal.weight = weight;
                }
            }
        }

        // 章节序号
        if (data.number !== undefined) {
            if (!isPlainObject(data.number)) {
                return {ok: false, message: "number 必须是一个对象。"};
            }
            const number = data.number;
            for (const key of ["color", "outlineColor"]) {
                if (number[key] !== undefined) {
                    const color = pickColor(number[key]);
                    if (color === null) {
                        return {ok: false, message: `number.${key} 不是合法颜色（要写成 #rrggbb）。`};
                    }
                    (next.number as any)[key] = color;
                }
            }
            if (type === "full") {
                if (number.enabled !== undefined) {
                    if (typeof number.enabled !== "boolean") {
                        return {ok: false, message: "number.enabled 只能是 true 或 false。"};
                    }
                    next.number.enabled = number.enabled;
                }
                if (number.position !== undefined) {
                    if (number.position !== "before" && number.position !== "after") {
                        return {ok: false, message: "number.position 只能是 before 或 after。"};
                    }
                    next.number.position = number.position;
                }
                if (number.separator !== undefined) {
                    if (typeof number.separator !== "string" || !number.separator.trim() || number.separator.length > 4) {
                        return {ok: false, message: "number.separator 请填 1~4 个字符，例如 . 或 -。"};
                    }
                    next.number.separator = number.separator.trim();
                }
            }
            // 序号字号属于「颜色 + 字号」的配色范围，两种包都认
            for (const key of ["size", "outlineSize"]) {
                if (number[key] !== undefined) {
                    const size = pickSize(number[key]);
                    if (size === null || size === undefined) {
                        return {ok: false, message: `number.${key} 必须是 6~120 的数字（不带 px），或留空。`};
                    }
                    (next.number as any)[key] = size;
                }
            }
        }

        if (type === "full") {
            for (const key of ["enabled", "levelTag", "topBar"]) {
                if (data[key] !== undefined) {
                    if (typeof data[key] !== "boolean") {
                        return {ok: false, message: `${key} 只能是 true 或 false。`};
                    }
                    (next as any)[key] = data[key];
                }
            }
            if (data.mode !== undefined) {
                if (data.mode !== "batch" && data.mode !== "level") {
                    return {ok: false, message: "mode 只能是 batch 或 level。"};
                }
                next.mode = data.mode;
            }
        }

        // 一个字段都没认出来（比如键名全写错）时不能假装成功，否则用户以为改了其实没动
        const changed = JSON.stringify(next) !== JSON.stringify(this.config);
        if (!changed) {
            return {
                ok: false,
                unchanged: true,
                message: "这份内容和当前设置完全一样，没有任何字段被改动。"
                    + "如果确实不一样，检查字段名：标题各级是 headings.h1.color，大纲全局是 outline.color，"
                    + "章节序号是 number.color / number.outlineColor。",
            };
        }

        return {ok: true, config: next, mode: type};
    }

    /** 把校验通过的配置落到面板与页面上 */
    private applySharedConfig(next: IPluginConfig) {
        this.assignConfig(next);
        this.refreshers.forEach((refresh) => refresh());
        this.applyVisibility();
        this.applyStyle();
        this.syncTopBar();
        this.updateTopBarState();
        void this.persist();
    }

    /** 复制到剪贴板，失败时退回选中文本的方式 */
    private async copyText(text: string): Promise<boolean> {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (error) {
            console.warn("outline-title-beautify: 写剪贴板失败，改用兜底方式", error);
        }
        try {
            const area = document.createElement("textarea");
            area.value = text;
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand("copy");
            area.remove();
            return ok;
        } catch (error) {
            return false;
        }
    }

    private buildShareContainer(): HTMLElement {
        const line = document.createElement("div");
        line.className = "otb-line";
        const status = document.createElement("span");
        status.className = "otb-share-status";

        const say = (text: string, bad = false) => {
            status.textContent = text;
            status.classList.toggle("otb-share-status--bad", bad);
            window.setTimeout(() => {
                if (status.textContent === text) {
                    status.textContent = "";
                }
            }, 4000);
        };

        const copyFull = document.createElement("button");
        copyFull.className = "b3-button b3-button--outline fn__size200";
        copyFull.textContent = "复制完整配置";
        copyFull.title = "复制全部设置（含字号、开关、颜色），适合换设备或备份";
        copyFull.addEventListener("click", () => {
            const text = this.buildShareJson("full");
            void this.copyText(text).then((ok) => say(ok ? "完整配置已复制，可直接粘贴分享" : "复制失败，请手动选中文本", !ok));
        });

        const copyColors = document.createElement("button");
        copyColors.className = "b3-button b3-button--outline fn__size200";
        copyColors.textContent = "复制配色方案";
        copyColors.title = "复制颜色与字号，别人导入时不会改掉他的开关，适合社区分享";
        copyColors.addEventListener("click", () => {
            const text = this.buildShareJson("colors");
            void this.copyText(text).then((ok) => say(ok ? "配色方案已复制，可直接粘贴分享" : "复制失败，请手动选中文本", !ok));
        });

        const edit = document.createElement("button");
        edit.className = "b3-button b3-button--outline fn__size200";
        edit.textContent = "粘贴 / 编辑配置";
        edit.title = "打开 JSON 编辑框：把别人的配置粘进来，或手动调整";
        edit.addEventListener("click", () => {
            this.openShareDialog(say);
        });

        // 「复制完整配置」暂时隐藏但保留实现，以后要用把下面这行的 display 去掉即可
        copyFull.style.display = "none";

        line.append(copyFull, copyColors, edit, status);
        return line;
    }

    /** 弹窗：编辑 / 粘贴 JSON → 校验 → 二次确认 → 生效 */
    private openShareDialog(say: (text: string, bad?: boolean) => void) {
        const mask = document.createElement("div");
        mask.className = "otb-json-mask";
        const box = document.createElement("div");
        box.className = "otb-json-box";

        const title = document.createElement("div");
        title.className = "otb-json-title";
        title.textContent = "配置 JSON";

        const hint = document.createElement("div");
        hint.className = "otb-json-hint";
        hint.textContent = "把别人分享的配色 JSON 整段粘贴进来，点「确定」会先检查格式，没问题再问你一次是否应用。"
            + "会自动识别：配色方案只更新标题颜色与字号，其余设置保留；完整配置按包内写到的字段更新。";

        const area = document.createElement("textarea");
        area.className = "otb-json-area";
        area.spellcheck = false;
        area.placeholder = "在这里粘贴配色 JSON";
        // 不预填现有配置：这个框只用于接收外来 JSON，想拿自己的配色用「复制配色方案」
        area.value = "";

        const msg = document.createElement("div");
        msg.className = "otb-json-msg";

        const actions = document.createElement("div");
        actions.className = "otb-json-actions";

        const close = () => {
            mask.remove();
        };

        const cancel = document.createElement("button");
        cancel.className = "b3-button b3-button--cancel fn__size200";
        cancel.textContent = "取消";
        cancel.addEventListener("click", close);

        const confirmBtn = document.createElement("button");
        confirmBtn.className = "b3-button b3-button--text fn__size200";
        confirmBtn.textContent = "确定";
        confirmBtn.addEventListener("click", () => {
            if (!area.value.trim()) {
                msg.textContent = "请先把配色 JSON 粘贴进来。";
                area.focus();
                return;
            }
            const result = this.parseShareJson(area.value);
            if (!result.ok) {
                msg.textContent = result.message ?? "这份配置无法使用。";
                return;
            }
            msg.textContent = "";
            const batchWarn = this.config.mode === "batch"
                ? "\n\n注意：当前是「批量模式」，只作用侧边大纲；正文标题的颜色、字号要切到「单独层级」模式才看得到。"
                : "";
            const tip = "即将更新本次配置的数据，未涉及到的配置项不会改动，是否确认？" + batchWarn;
            if (!window.confirm(tip)) {
                return;
            }
            this.applySharedConfig(result.config as IPluginConfig);
            close();
            say(result.mode === "colors" ? "配色已应用" : "配置已应用");
        });

        actions.append(cancel, confirmBtn);
        box.append(title, hint, area, msg, actions);
        mask.appendChild(box);
        mask.addEventListener("mousedown", (event) => {
            event.stopPropagation();
            if (event.target === mask) {
                close();
            }
        });
        // Esc 只关这个弹窗：stopPropagation 防止事件继续往上冒泡，把思源的设置窗口一起关掉
        mask.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.stopPropagation();
                event.preventDefault();
                close();
            }
        });
        area.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.stopPropagation();
                close();
            }
        });
        document.body.appendChild(mask);
        area.focus();
        area.setSelectionRange(0, 0);
    }

    /** 单独层级模式：每级一行，「正文区域」和「大纲区域」的字号分开填，颜色与字重两边共用 */
    private buildLevelBlock(): HTMLElement {
        const block = document.createElement("div");

        block.appendChild(this.buildHint("每一级两列：「正文区域」管正文里这一级的标题，「大纲区域」管侧边大纲里这一级的条目，各调各的。"
            + "字号只填数字，单位是 px（例如 22）。颜色和字重两边共用，保证正文与大纲看起来一致；任意一项留空即跟随主题。"));
        block.appendChild(this.buildHint("字重就是粗细，400 常规、500 中等、600 半粗、700 粗体、800 特粗。"
            + "它依赖当前字体本身：很多字体只做了 400 和 700，选 500 / 600 / 800 会被系统就近替换，看起来就没变化。"));

        const levels = document.createElement("div");
        levels.appendChild(this.buildLevelHeader());
        LEVELS.forEach((level) => {
            levels.append(this.buildLevelLine(level, this.config.body[level]));
        });
        block.appendChild(levels);

        this.levelBlockEl = block;
        return block;
    }

    /** 序号配置容器：序号开关关闭时整体隐藏 */
    private buildNumberContainer(): HTMLElement {
        const container = document.createElement("div");
        container.className = "otb-groups";

        const line1 = document.createElement("div");
        line1.className = "otb-line";
        line1.append(
            this.buildLabel("位置"),
            this.buildNumberPositionSelect(),
            this.buildLabel("分隔符"),
            this.buildSeparatorInput(),
        );

        const line2 = document.createElement("div");
        line2.className = "otb-line";
        line2.append(
            this.buildLabel("正文区域"),
            this.buildColorInput(this.config.number, "#8b9099"),
            this.buildSizeInput(this.config.number, "size", "字号"),
            this.buildClearButton(this.config.number, "清空正文序号的样式，跟随标题", ["color", "size"]),
        );

        const line3 = document.createElement("div");
        line3.className = "otb-line";
        line3.append(
            this.buildLabel("大纲区域"),
            this.buildColorInput(this.config.number, "#8b9099", "outlineColor"),
            this.buildSizeInput(this.config.number, "outlineSize", "字号"),
            this.buildClearButton(this.config.number, "清空大纲序号的样式，跟随标题", ["outlineColor", "outlineSize"]),
        );

        container.append(line1, line2, line3);
        this.numberBlockEl = container;
        return container;
    }

    // ── 设置面板 ──────────────────────────────────────────────

    private initSetting() {
        this.refreshers = [];
        this.modeRadios = [];
        this.batchBlockEl = null;
        this.levelBlockEl = null;
        this.numberBlockEl = null;

        this.setting = new Setting({});
        const addItem = (options: any) => {
            (this.setting as any).addItem(options);
        };

        // ① 插件总控
        addItem({
            title: "启用插件",
            description: "关闭后移除全部标题样式与章节序号，恢复主题原本的样子。"
                + "本插件设置的标题样式优先级最高，会覆盖当前主题自带的标题颜色、字号、字重；"
                + "任意一项留空即表示跟随主题。",
            actionElement: this.buildSwitch(() => this.config.enabled, (value) => {
                this.config.enabled = value;
                this.applyVisibility();
                this.updateTopBarState();
                void this.persist();
            }),
        });

        // ② 标题样式：两种模式互斥
        const titleBlock = document.createElement("div");
        titleBlock.className = "otb-groups";
        titleBlock.append(
            this.buildModeRadios(),
            this.buildHint("两种模式互斥，只生效一套；未被选中的那套自动变灰、不可编辑。"),
            this.buildBatchBlock(),
            this.buildLevelBlock(),
        );
        addItem({
            title: "标题样式",
            direction: "row",
            actionElement: titleBlock,
        });

        // ③ 配色分享（跟配色放一起，紧跟标题样式）
        addItem({
            title: "配色分享（JSON）",
            description: "复制成一段文字发给别人，或把别人给的粘进来套用。"
                + "「复制配色方案」只含颜色，不会改掉对方的字号和开关；「复制完整配置」含全部设置。"
                + "粘贴后自动识别是哪一种，格式不对整份拒绝，通过后再确认一次才生效。",
            actionElement: this.buildShareContainer(),
        });

        // ④ 章节序号
        const numBlock = document.createElement("div");
        numBlock.className = "otb-groups";
        const numHead = document.createElement("div");
        numHead.className = "otb-line";
        numHead.append(
            this.buildLabel("启用章节序号"),
            this.buildSwitch(() => this.config.number.enabled, (value) => {
                this.config.number.enabled = value;
                this.applyVisibility();
                void this.persist();
            }),
        );
        numBlock.append(
            numHead,
            this.buildNumberContainer(),
            this.buildHint("按标题嵌套层级生成 1 / 1.1 / 1.1.1；正文与侧边大纲共用同一份编号，因此两边必然一致。"
                + "序号的颜色和字号分「正文区域」「大纲区域」两套，留空时各自跟随对应标题的颜色和字号。"
                + "若主题（例如 SiYuanSimpleTheme）自带标题编号，会出现两套序号叠加，请先关闭主题自带编号。"),
        );
        addItem({
            title: "章节序号",
            direction: "row",
            actionElement: numBlock,
        });

        // ⑤ 顶栏快捷按钮
        addItem({
            title: "顶栏快捷按钮",
            description: "在思源右上角显示一个按钮，点击直接打开本插件的设置面板，不必再从插件列表进入。"
                + "按钮右键有快捷菜单（打开设置 / 临时停用 / 重置）。移动端与独立设置窗口不显示该按钮。",
            actionElement: this.buildSwitch(() => this.config.topBar, (value) => {
                this.config.topBar = value;
                this.syncTopBar();
                void this.persist();
            }),
        });

        // ⑥ 显示标题级别标记
        addItem({
            title: "显示标题级别",
            description: "开启后，正文标题文字前会标出 [H1]–[H6]，不用把光标移到标题上也能看清层级。"
                + "标记沿用标题自己的颜色、字体和字重，只是字号略小；与章节序号可以同时开启，"
                + "形如「[H2] 2.1 标题」。仅正文区域显示，侧边大纲不显示；"
                + "标记只是显示效果，不会写进笔记原文。",
            actionElement: this.buildSwitch(() => this.config.levelTag, (value) => {
                this.config.levelTag = value;
                this.applyStyle();
                void this.persist();
            }),
        });

        // ⑦ 重置
        const reset = document.createElement("button");
        reset.className = "b3-button b3-button--outline fn__size200";
        reset.textContent = "重置全部设置";
        reset.addEventListener("click", () => this.resetAll());
        addItem({
            title: "重置全部设置",
            description: "恢复默认：两套标题样式全部跟随主题，关闭章节序号与标题级别标记，保留顶栏按钮",
            actionElement: reset,
        });

        this.applyVisibility();
    }

    private resetAll() {
        const topBar = this.config.topBar;
        this.assignConfig(cloneConfig(DEFAULT_CONFIG));
        this.config.topBar = topBar;
        this.refreshers.forEach((refresh) => refresh());
        this.applyVisibility();
        this.syncTopBar();
        void this.persist();
    }

    /** 按互斥模式与开关状态切换自建容器的可编辑性/显隐，无需重建面板 */
    private applyVisibility() {
        const batch = this.config.mode === "batch";
        const numberOn = this.config.enabled && this.config.number.enabled;

        this.modeRadios.forEach(({value, el, input}) => {
            const on = this.config.mode === value;
            input.checked = on;
            el.classList.toggle("otb-mode--on", on);
        });

        if (this.batchBlockEl) {
            this.batchBlockEl.classList.toggle("otb-off", !batch);
        }
        if (this.levelBlockEl) {
            // 互斥时只降透明度并锁死交互，保留内容方便对照
            this.levelBlockEl.classList.toggle("otb-off", batch);
        }
        if (this.numberBlockEl) {
            this.numberBlockEl.style.display = numberOn ? "" : "none";
        }
    }

    // ── 顶栏快捷按钮 ──────────────────────────────────────────

    private syncTopBar() {
        if (!this.config.topBar) {
            this.destroyTopBar();
            return;
        }
        if (this.topBarBtn) {
            this.updateTopBarState();
            return;
        }
        const button = this.addTopBar({
            id: TOPBAR_ID,
            icon: TOPBAR_ICON,
            title: "标题与大纲美化 · 打开设置",
            position: "right",
            callback: () => {
                this.openSetting();
            },
            contextMenu: (menu: any) => {
                menu.addItem({
                    label: "打开设置",
                    click: () => this.openSetting(),
                });
                menu.addItem({
                    label: this.config.enabled ? "临时停用样式" : "启用样式",
                    click: () => {
                        this.config.enabled = !this.config.enabled;
                        this.refreshers.forEach((refresh) => refresh());
                        this.applyVisibility();
                        this.updateTopBarState();
                        void this.persist();
                    },
                });
                menu.addItem({
                    label: "重置全部设置",
                    click: () => this.resetAll(),
                });
            },
        });
        this.topBarBtn = button ?? null;
        if (!this.topBarBtn) {
            // 顶栏尚未就绪（加载早期或独立设置窗口）时，稍后重试一次
            window.setTimeout(() => {
                if (!this.topBarBtn && this.config.topBar) {
                    this.syncTopBar();
                }
            }, 800);
            return;
        }
        this.updateTopBarState();
    }

    private updateTopBarState() {
        this.topBarBtn?.classList.toggle("otb-tb-off", !this.config.enabled);
    }

    private destroyTopBar() {
        if (!this.topBarBtn) {
            return;
        }
        try {
            this.removeTopBar(TOPBAR_ID);
        } catch (error) {
            console.warn("outline-title-beautify: 移除顶栏按钮失败", error);
        }
        this.topBarBtn = null;
    }

    // ── 样式注入 ──────────────────────────────────────────────

    private buildCss(): string {
        if (!this.config.enabled) {
            return "";
        }
        const parts: string[] = [];
        if (this.config.mode === "batch") {
            // 批量模式：只作用于侧边大纲，不碰正文
            parts.push(this.buildOutlineGlobalRules());
        } else {
            parts.push(this.buildHeadingRules(this.config.body, "body"));
            parts.push(this.buildHeadingRules(this.config.body, "outline"));
        }
        // 级别标记是独立元素（插在标题文字前），序号依旧是伪元素，两者互不占用同一个 ::before
        parts.push(this.buildNumberRules());
        parts.push(this.buildLevelRules());
        return parts.filter(Boolean).join("\n\n");
    }

    private buildHeadingRules(set: TStyleSet, target: "body" | "outline"): string {
        const blocks: string[] = [];
        LEVELS.forEach((level) => {
            const style = set[level];
            if (!style) {
                return;
            }
            const declarations: string[] = [];
            if (style.color) {
                declarations.push(`color: ${style.color} !important;`);
            }
            // 字号分两处：正文标题用 size，侧边大纲用 outlineSize，各自独立
            const size = normalizeSize(target === "body" ? style.size : style.outlineSize);
            if (size) {
                declarations.push(`font-size: ${size} !important;`);
            }
            if (style.weight) {
                declarations.push(`font-weight: ${style.weight} !important;`);
            }
            if (declarations.length === 0) {
                return;
            }
            const selector = target === "body"
                ? [
                    `div.protyle-wysiwyg div[data-type="NodeHeading"][data-subtype="${level}"]`,
                    `.b3-typography ${level}`,
                ].join(",\n")
                : [
                    `#sidebar [data-type="sidebar-outline"] .b3-list-item[data-subtype="${level}"] .b3-list-item__text`,
                    `.sy__outline .b3-list-item[data-subtype="${level}"] .b3-list-item__text`,
                ].join(",\n");
            blocks.push(`${selector} {\n  ${declarations.join("\n  ")}\n}`);
        });
        return blocks.join("\n\n");
    }

    private buildOutlineGlobalRules(): string {
        const global = this.config.outlineGlobal;
        if (!global.enabled) {
            return "";
        }
        const declarations: string[] = [];
        if (global.color) {
            declarations.push(`color: ${global.color} !important;`);
        }
        if (global.weight) {
            declarations.push(`font-weight: ${global.weight} !important;`);
        }
        if (declarations.length === 0) {
            return "";
        }
        const scope = global.onlyH12
            ? [
                '#sidebar [data-type="sidebar-outline"] .b3-list-item[data-subtype="h1"] .b3-list-item__text',
                '#sidebar [data-type="sidebar-outline"] .b3-list-item[data-subtype="h2"] .b3-list-item__text',
                '.sy__outline .b3-list-item[data-subtype="h1"] .b3-list-item__text',
                '.sy__outline .b3-list-item[data-subtype="h2"] .b3-list-item__text',
            ].join(",\n")
            : [
                '#sidebar [data-type="sidebar-outline"] .b3-list-item__text',
                ".sy__outline .b3-list-item__text",
            ].join(",\n");
        return `${scope} {\n  ${declarations.join("\n  ")}\n}`;
    }

    private buildNumberRules(): string {
        const number = this.config.number;
        if (!number.enabled) {
            return "";
        }
        const pseudo = number.position === "after" ? "::after" : "::before";
        // 序号放在前面、且级别标记也开着时：合成一条 ::before，顺序是「序号 (H3) 」
        // 用序号自己的字号颜色，序号一个像素都不会变；不再另起规则抢同一个伪元素
        const mergeTag = this.config.levelTag && number.position === "before";
        const bodyContent = mergeTag
            ? `content: attr(${NUM_ATTR}) "\\00a0" "(" attr(${LVL_ATTR}) ")" "\\00a0";`
            : `content: attr(${NUM_ATTR}) "\\00a0";`;
        // 大纲区域永远只显示序号，级别标记只在正文出现
        const outlineContent = `content: attr(${NUM_ATTR}) "\\00a0";`;

        // 正文区域、大纲区域各自一套颜色/字号，留空即跟随同级标题
        const bodyDeclarations: string[] = [bodyContent];
        if (number.color) {
            bodyDeclarations.push(`color: ${number.color} !important;`);
        }
        const bodySize = normalizeSize(number.size);
        if (bodySize) {
            bodyDeclarations.push(`font-size: ${bodySize} !important;`);
        }

        const outlineDeclarations: string[] = [outlineContent];
        if (number.outlineColor) {
            outlineDeclarations.push(`color: ${number.outlineColor} !important;`);
        }
        const outlineSize = normalizeSize(number.outlineSize);
        if (outlineSize) {
            outlineDeclarations.push(`font-size: ${outlineSize} !important;`);
        }

        const bodySelector = `div.protyle-wysiwyg div[data-type="NodeHeading"] > [contenteditable][${NUM_ATTR}]${pseudo}`;
        const outlineSelector = [
            `#sidebar [data-type="sidebar-outline"] .b3-list-item__text[${NUM_ATTR}]${pseudo}`,
            `.sy__outline .b3-list-item__text[${NUM_ATTR}]${pseudo}`,
        ].join(",\n");
        return `${bodySelector} {\n  ${bodyDeclarations.join("\n  ")}\n}\n\n`
            + `${outlineSelector} {\n  ${outlineDeclarations.join("\n  ")}\n}`;
    }

    /**
     * 标题级别标记 (H1)–(H6)，用标题可编辑层自己的 ::before 渲染，纯 CSS 生成：
     * 不插入任何真实节点，所以不会被思源搬进正文、不会越积越多，也写不进笔记。
     * 两种情况：
     * 1) 序号放在前面时，与序号合并成一条规则（序号在前、标记在后），这里不再声明，避免抢同一个 ::before；
     * 2) 其余情况（序号关掉、或序号放在后面）标记自己占 ::before，字号比标题小一号。
     */
    private buildLevelRules(): string {
        if (!this.config.levelTag) {
            return "";
        }
        if (this.config.number.enabled && this.config.number.position === "before") {
            return "";
        }
        const selector = `div.protyle-wysiwyg div[data-type="NodeHeading"] > [contenteditable][${LVL_ATTR}]::before`;
        return `${selector} {\n  content: "(" attr(${LVL_ATTR}) ")" "\\00a0";\n  font-size: 0.85em !important;\n}`;
    }

    private applyStyle() {
        if (!this.styleEl || !this.styleEl.isConnected) {
            this.styleEl = document.createElement("style");
            this.styleEl.id = STYLE_ID;
            document.head.appendChild(this.styleEl);
        }
        // 面板样式常驻；标题样式与序号样式随总开关变化
        this.styleEl.textContent = PANEL_CSS + (this.config.enabled ? this.buildCss() : "");

        if (!this.config.enabled) {
            this.clearNumbers();
            this.clearLevelTags();
            return;
        }
        // 级别标记是同步的纯属性写入，很便宜，直接落；序号才需要异步算
        this.applyLevelTags();
        if (!this.config.number.enabled) {
            this.clearNumbers();
            return;
        }
        this.requestNumbers();
    }

    private removeStyle() {
        this.styleEl?.remove();
        this.styleEl = null;
        document.getElementById(STYLE_ID)?.remove();
        document.getElementById(LEGACY_STYLE_ID)?.remove();
    }

    // ── 章节序号 ──────────────────────────────────────────────

    /** 序号或级别标记任一开启，才需要跟着文档变化刷新 */
    private marksActive(): boolean {
        return this.config.enabled && (this.config.number.enabled || this.config.levelTag);
    }

    private onDocChanged = () => {
        if (!this.marksActive()) {
            return;
        }
        this.requestNumbers();
        // 大纲是异步渲染的，补一次延迟刷新
        if (this.retryTimer !== null) {
            window.clearTimeout(this.retryTimer);
        }
        this.retryTimer = window.setTimeout(() => {
            this.retryTimer = null;
            this.requestNumbers();
        }, 900);
    };

    private onWsMain = (event: any) => {
        if (!this.marksActive()) {
            return;
        }
        const cmd = event?.detail?.cmd as string | undefined;
        if (!cmd) {
            return;
        }
        const commands = [
            "transactions",
            "reload",
            "create",
            "delete",
            "move",
            "rename",
            "mount",
            "unmount",
        ];
        if (commands.indexOf(cmd) >= 0) {
            this.requestNumbers();
        }
    };

    private attachObserver() {
        if (this.observer) {
            return;
        }
        this.observer = new MutationObserver((records) => {
            if (this.applyingNumbers || !this.marksActive()) {
                return;
            }
            const needRefresh = records.some((record) => {
                const target = record.target as HTMLElement | null;
                if (target?.closest?.(".protyle-wysiwyg")) {
                    return false;
                }
                return Array.from(record.addedNodes).some((node) => {
                    const element = node as HTMLElement;
                    if (element?.nodeType !== Node.ELEMENT_NODE) {
                        return false;
                    }
                    return !element.closest?.(".protyle-wysiwyg");
                });
            });
            if (needRefresh) {
                this.requestNumbers();
            }
        });
        this.observer.observe(document.body, {childList: true, subtree: true});
    }

    /**
     * 序号刷新的唯一入口。
     * 切文档、改配置、内核推送、大纲重渲染都会走到这里，短时间可能连点几十次，
     * 因此统一做防抖：每次请求把计时器重置为“静默 300ms 后执行”；
     * 同时记录本轮第一次请求时间，累计超过 1.2s 就立即执行，避免持续触发把它一直往后拖。
     * 立即性需求（例如刚切完文档）由调用方另设的补刷兜底，不必提高这里的优先级。
     */
    private requestNumbers() {
        const now = Date.now();
        if (this.numberPendingSince === 0) {
            this.numberPendingSince = now;
        }
        if (this.numberTimer !== null) {
            window.clearTimeout(this.numberTimer);
            this.numberTimer = null;
        }
        const wait = now - this.numberPendingSince >= NUM_DEBOUNCE_MAX_WAIT ? 0 : NUM_DEBOUNCE_QUIET;
        this.numberTimer = window.setTimeout(() => {
            this.numberTimer = null;
            this.numberPendingSince = 0;
            this.refreshNumbers();
        }, wait);
    }

    private refreshNumbers() {
        if (!this.config.enabled) {
            this.clearNumbers();
            this.clearLevelTags();
            return;
        }
        this.applyLevelTags();
        if (!this.config.number.enabled) {
            this.clearNumbers();
            return;
        }
        // 同一时刻只认最后一次请求的结果，先发的慢请求回来时直接丢弃
        const seq = ++this.numberSeq;
        void this.refreshNumbersAsync(seq);
    }

    private async refreshNumbersAsync(seq: number) {
        try {
            const map = await this.computeNumbers();
            if (seq !== this.numberSeq) {
                return;
            }
            if (!this.config.enabled || !this.config.number.enabled) {
                this.clearNumbers();
                return;
            }
            this.applyNumbers(map);
        } catch (error) {
            console.warn("outline-title-beautify: 计算章节序号失败", error);
        }
    }

    /**
     * 优先从内核接口 /api/outline/getDocOutline 取整篇文档的大纲树来编号：
     * 长文档的编辑器是分块懒加载的，DOM 里只有当前已加载的部分，
     * 直接数 DOM 会导致只给“看得见的那几段”编号；大纲接口返回的是全量标题树，不受懒加载影响。
     * 注意接口的子节点字段是 blocks（不是 children），层级取自 subType（h1–h6）。
     */
    private async computeNumbers(): Promise<Map<string, string>> {
        const separator = this.config.number.separator || ".";
        const map = new Map<string, string>();
        const docIds = this.collectDocIds();
        let apiUsed = false;

        for (const docId of docIds) {
            try {
                const response: any = await fetchSyncPost("/api/outline/getDocOutline", {id: docId});
                if (response?.code !== 0 || !Array.isArray(response.data) || response.data.length === 0) {
                    continue;
                }
                const entries: Array<{id: string; level: number}> = [];
                this.collectOutlineEntries(response.data, entries);
                if (entries.length === 0) {
                    continue;
                }
                apiUsed = true;
                // 关键：每篇文档各自从 1 开始编号。
                // 思源会把多个标签页的编辑器同时留在 DOM 里，把它们的标题混进同一个序列编号，
                // 就会出现“当前文档的序号接着别的文档往下数”的问题。
                this.numberEntries(entries, separator).forEach((value, id) => {
                    map.set(id, value);
                });
            } catch (error) {
                console.warn("outline-title-beautify: 获取文档大纲失败", docId, error);
            }
        }

        if (apiUsed) {
            return map;
        }
        // 接口不可用时退回 DOM 计算（至少当前可见部分正确）
        return this.computeNumbersFromDom();
    }

    /** 收集当前打开文档的根块 id */
    private collectDocIds(): string[] {
        const ids = new Set<string>();
        document.querySelectorAll<HTMLElement>(".protyle-title[data-node-id]").forEach((title) => {
            const id = title.getAttribute("data-node-id");
            if (id) {
                ids.add(id);
            }
        });
        if (ids.size === 0) {
            // 兜底：部分布局下标题块可能挂在其它的容器里
            document.querySelectorAll<HTMLElement>(".protyle .protyle-breadcrumb [data-node-id]").forEach((item) => {
                const id = item.getAttribute("data-node-id");
                if (id) {
                    ids.add(id);
                }
            });
        }
        return Array.from(ids);
    }

    /** 把大纲树摊平成「按文档顺序排列的标题 + 级别」，children 键也兼容 */
    private collectOutlineEntries(nodes: any[], out: Array<{id: string; level: number}>, depth = 1) {
        nodes.forEach((node) => {
            if (!node || typeof node !== "object") {
                return;
            }
            const id = node.id;
            if (typeof id === "string" && id) {
                out.push({id, level: this.outlineNodeLevel(node, depth)});
            }
            const blocks = node.blocks;
            if (Array.isArray(blocks) && blocks.length > 0) {
                this.collectOutlineEntries(blocks, out, depth + 1);
            }
            const children = node.children;
            if (Array.isArray(children) && children.length > 0) {
                this.collectOutlineEntries(children, out, depth + 1);
            }
        });
    }

    /** 层级优先取 subType（h1–h6），没有再退回树深度 */
    private outlineNodeLevel(node: any, depth: number): number {
        const subType = node.subType ?? node.subtype ?? node.data?.subType;
        if (typeof subType === "string") {
            const matched = /^h([1-6])$/.exec(subType.trim().toLowerCase());
            if (matched) {
                return Number(matched[1]);
            }
        }
        const level = Number(node.level);
        if (level >= 1 && level <= 6) {
            return level;
        }
        return Math.min(Math.max(depth, 1), 6);
    }

    /** 用标题级别栈把级别换算成实际嵌套深度，生成 1 / 1.1 / 1.1.1（每次调用都从 1 开始，不跨文档累加） */
    private numberEntries(entries: Array<{id: string; level: number}>, separator: string): Map<string, string> {
        const map = new Map<string, string>();
        const counters = [0, 0, 0, 0, 0, 0, 0];
        const levelStack: number[] = [];

        entries.forEach(({id, level}) => {
            while (levelStack.length > 0 && levelStack[levelStack.length - 1] >= level) {
                levelStack.pop();
            }
            levelStack.push(level);
            const current = levelStack.length;

            counters[current] += 1;
            for (let index = current + 1; index < counters.length; index++) {
                counters[index] = 0;
            }
            map.set(id, counters.slice(1, current + 1).join(separator));
        });

        return map;
    }

    /**
     * 退回方案：按正文标题块的文档顺序计算层级编号（只覆盖已加载的块）。
     * 编号按“实际嵌套深度”生成，跳过层级时不会出现 0 占位或重号。
     */
    private computeNumbersFromDom(): Map<string, string> {
        const map = new Map<string, string>();
        const separator = this.config.number.separator || ".";

        document.querySelectorAll<HTMLElement>(".protyle-wysiwyg").forEach((wysiwyg) => {
            if (wysiwyg.parentElement?.closest(".protyle-wysiwyg")) {
                // 跳过嵌套在其它编辑器里的嵌入文档
                return;
            }
            const counters = [0, 0, 0, 0, 0, 0, 0];
            const levelStack: number[] = [];
            wysiwyg.querySelectorAll<HTMLElement>('div[data-type="NodeHeading"][data-subtype]').forEach((block) => {
                if (block.closest(".protyle-wysiwyg") !== wysiwyg) {
                    return;
                }
                const id = block.getAttribute("data-node-id");
                if (!id) {
                    return;
                }
                const subtype = block.getAttribute("data-subtype") ?? "h1";
                const level = Math.min(Math.max(Number.parseInt(subtype.slice(1), 10) || 1, 1), 6);

                // 用标题层级栈把“标题级别”换算成“实际层级深度”
                while (levelStack.length > 0 && levelStack[levelStack.length - 1] >= level) {
                    levelStack.pop();
                }
                levelStack.push(level);
                const depth = levelStack.length;

                counters[depth] += 1;
                for (let index = depth + 1; index < counters.length; index++) {
                    counters[index] = 0;
                }
                map.set(id, counters.slice(1, depth + 1).join(separator));
            });
        });

        return map;
    }

    private applyNumbers(map: Map<string, string>) {
        this.applyingNumbers = true;
        try {
            document.querySelectorAll<HTMLElement>('div.protyle-wysiwyg div[data-type="NodeHeading"][data-node-id]')
                .forEach((block) => {
                    const editable = Array.from(block.children).find((child) =>
                        (child as HTMLElement).hasAttribute("contenteditable")
                    ) as HTMLElement | undefined;
                    if (editable) {
                        this.setNumberAttribute(editable, map.get(block.getAttribute("data-node-id") ?? ""));
                    }
                });

            document.querySelectorAll<HTMLElement>(
                '#sidebar [data-type="sidebar-outline"] .b3-list-item[data-node-id], '
                + ".sy__outline .b3-list-item[data-node-id]",
            ).forEach((item) => {
                const text = item.querySelector<HTMLElement>(".b3-list-item__text");
                if (text) {
                    this.setNumberAttribute(text, map.get(item.getAttribute("data-node-id") ?? ""));
                }
            });

            // 清理已经失效的编号（已删块、已不在当前文档的条目）
            document.querySelectorAll<HTMLElement>(`[${NUM_ATTR}]`).forEach((element) => {
                const owner = element.closest<HTMLElement>("[data-node-id]");
                const id = owner?.getAttribute("data-node-id") ?? "";
                if (!map.has(id)) {
                    element.removeAttribute(NUM_ATTR);
                }
            });
        } finally {
            this.applyingNumbers = false;
        }
    }

    /** 只有内容变化时才写属性，避免无谓的 DOM 抖动 */
    private setNumberAttribute(element: HTMLElement, value: string | undefined) {
        if (!value) {
            if (element.hasAttribute(NUM_ATTR)) {
                element.removeAttribute(NUM_ATTR);
            }
            return;
        }
        if (element.getAttribute(NUM_ATTR) !== value) {
            element.setAttribute(NUM_ATTR, value);
        }
    }

    private clearNumbers() {
        document.querySelectorAll<HTMLElement>(`[${NUM_ATTR}]`).forEach((element) => {
            element.removeAttribute(NUM_ATTR);
        });
    }

    // ── 标题级别标记 ──────────────────────────────────────────

    /**
     * 只往标题可编辑层写 data-otb-lv="H3"，标记文字由 CSS ::before 生成。
     * 纯属性写入、幂等，反复刷新也只有一份；不插入真实节点，
     * 所以既不会被思源搬进正文、也不会被当成内容存进笔记。
     * 侧边大纲不处理，表格单元格里的标题跳过。
     */
    private applyLevelTags() {
        const enabled = this.config.enabled && this.config.levelTag;
        this.applyingNumbers = true;
        try {
            // 清掉早期版本插进去的真实节点，防止历史残留继续堆着
            this.purgeLevelTagNodes();
            const blocks = document.querySelectorAll<HTMLElement>(
                'div.protyle-wysiwyg div[data-type="NodeHeading"]',
            );
            blocks.forEach((block) => {
                // 上一版把标记属性写在标题块上，这里一并清掉，避免旧属性残留
                if (block.hasAttribute(LVL_ATTR)) {
                    block.removeAttribute(LVL_ATTR);
                }
                const editable = Array.from(block.children).find((child) =>
                    (child as HTMLElement).hasAttribute("contenteditable")
                ) as HTMLElement | undefined;
                if (!editable) {
                    return;
                }
                const label = (block.getAttribute("data-subtype") ?? "").toUpperCase();
                const skip = !enabled
                    || !/^H[1-6]$/.test(label)
                    || !!block.closest(".table__cell, .table__cell-rich");
                if (skip) {
                    if (editable.hasAttribute(LVL_ATTR)) {
                        editable.removeAttribute(LVL_ATTR);
                    }
                    return;
                }
                if (editable.getAttribute(LVL_ATTR) !== label) {
                    editable.setAttribute(LVL_ATTR, label);
                }
            });
            if (!enabled) {
                document.querySelectorAll<HTMLElement>(`[${LVL_ATTR}]`).forEach((element) => {
                    element.removeAttribute(LVL_ATTR);
                });
            }
        } finally {
            this.applyingNumbers = false;
        }
    }

    /** 删除 1.3.x 试过的 span 方案留下的节点（可能被思源搬进了 contenteditable） */
    private purgeLevelTagNodes() {
        document.querySelectorAll<HTMLElement>(`.${LVL_CLASS}`).forEach((node) => node.remove());
    }

    private clearLevelTags() {
        this.purgeLevelTagNodes();
        document.querySelectorAll<HTMLElement>(`[${LVL_ATTR}]`).forEach((block) => {
            block.removeAttribute(LVL_ATTR);
        });
    }
}
