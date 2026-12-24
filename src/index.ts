import { Plugin, Setting, fetchSyncPost } from "siyuan";

type TLevel = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
type TMode = "batch" | "level";

const LEVELS: TLevel[] = ["h1", "h2", "h3", "h4", "h5", "h6"];

const WEIGHT_OPTIONS: Array<[string, string]> = [
    ["", "跟随主题"],
    ["400", "400 常规"],
    ["500", "500 中等"],
    ["600", "600 半粗"],
    ["700", "700 粗体"],
    ["800", "800 特粗"],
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

        // ③ 章节序号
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

        // ④ 顶栏快捷按钮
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

        // ⑤ 显示标题级别标记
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

        // ⑥ 重置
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
