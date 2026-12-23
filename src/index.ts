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
.otb-subtitle { margin: 8px 0 2px; font-size: 11px; opacity: .65; }
.otb-level { flex: 0 0 28px; font-size: 12px; }
.otb-name { flex: 0 0 auto; font-size: 12px; }
.otb-field { width: 66px; min-width: 66px; height: 26px; padding: 0 6px; font-size: 12px; }
.otb-weight { height: 26px; padding: 0 4px; font-size: 12px; }
.otb-color { width: 38px; height: 26px; padding: 0 2px; border: 1px solid var(--b3-border-color);
  border-radius: 4px; background: transparent; cursor: pointer; }
.otb-color--unset { opacity: .45; }
.otb-clear { min-height: 24px; padding: 0 6px; font-size: 12px; line-height: 24px; }
.otb-off { opacity: .32; filter: saturate(.3); pointer-events: none; }
.otb-tb-off { opacity: .45; }
`;

interface IHeadingStyle {
    /** 字号，可填 24 / 24px；留空表示跟随主题 */
    size: string;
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
    /** 序号颜色，留空跟随标题颜色 */
    color: string;
    /** 序号字号，留空跟随标题字号 */
    size: string;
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
    syncStyle: boolean;
    body: TStyleSet;
    outline: TStyleSet;
    outlineGlobal: IOutlineGlobalConfig;
    number: INumberConfig;
    /** 顶栏快捷按钮 */
    topBar: boolean;
}

const emptyStyle = (): IHeadingStyle => ({size: "", color: "", weight: ""});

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
    syncStyle: true,
    body: emptySet(),
    outline: emptySet(),
    outlineGlobal: {
        enabled: false,
        onlyH12: false,
        weight: "",
        color: "#d23f31",
    },
    number: {
        enabled: false,
        position: "before",
        separator: ".",
        color: "",
        size: "",
    },
    topBar: true,
};

const cloneConfig = (config: IPluginConfig): IPluginConfig => JSON.parse(JSON.stringify(config)) as IPluginConfig;

/** 纯数字自动补 px，其余（em、rem、%、pt 等）原样使用 */
const normalizeSize = (value: string): string => {
    const text = (value ?? "").trim();
    if (!text) {
        return "";
    }
    return /^\d+(\.\d+)?$/.test(text) ? `${text}px` : text;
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
    private syncHintEl: HTMLElement | null = null;
    private outlineBlockEl: HTMLElement | null = null;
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
        this.config.syncStyle = next.syncStyle;
        this.config.topBar = next.topBar;
        LEVELS.forEach((level) => {
            Object.assign(this.config.body[level], next.body[level]);
            Object.assign(this.config.outline[level], next.outline[level]);
        });
        Object.assign(this.config.outlineGlobal, next.outlineGlobal);
        Object.assign(this.config.number, next.number);
    }

    private normalizeConfig(saved: any): IPluginConfig {
        const base = cloneConfig(DEFAULT_CONFIG);
        if (!saved || typeof saved !== "object") {
            return base;
        }

        const config: IPluginConfig = {
            enabled: typeof saved.enabled === "boolean" ? saved.enabled : base.enabled,
            mode: saved.mode === "batch" || saved.mode === "level" ? saved.mode : base.mode,
            syncStyle: typeof saved.syncStyle === "boolean" ? saved.syncStyle : base.syncStyle,
            body: this.normalizeSet(saved.body, base.body),
            outline: this.normalizeSet(saved.outline, base.outline),
            outlineGlobal: {...base.outlineGlobal, ...(saved.outlineGlobal ?? {})},
            number: {...base.number, ...(saved.number ?? {})},
            topBar: typeof saved.topBar === "boolean" ? saved.topBar : base.topBar,
        };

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

    private buildSizeInput(style: {size: string}): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "b3-text-field otb-field";
        input.placeholder = "字号";
        input.title = "填字号，例如 22 或 22px，也支持 1.2em；留空表示跟随主题";
        input.value = style.size;
        input.addEventListener("change", () => {
            style.size = input.value.trim();
            void this.persist();
        });
        this.refreshers.push(() => {
            input.value = style.size;
        });
        return input;
    }

    private buildColorInput(style: {color: string}, fallback = "#d23f31"): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "color";
        input.className = "otb-color";
        input.value = style.color || fallback;
        input.title = "点击选择颜色；点“默认”恢复跟随主题";
        const sync = () => {
            input.value = style.color || fallback;
            input.classList.toggle("otb-color--unset", !style.color);
        };
        sync();
        input.addEventListener("input", () => {
            style.color = input.value;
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

    /** 一行标题配置：H1 | 字号 | 颜色 | 字重 | 默认 */
    private buildLevelLine(level: TLevel, style: IHeadingStyle): HTMLElement {
        const line = document.createElement("div");
        line.className = "otb-line";

        const label = document.createElement("span");
        label.className = "otb-level";
        label.textContent = level.toUpperCase();

        line.append(
            label,
            this.buildSizeInput(style),
            this.buildColorInput(style),
            this.buildWeightSelect(style),
            this.buildClearButton(style, "清空本级的字号、颜色、字重，恢复跟随主题", ["size", "color", "weight"]),
        );
        return line;
    }

    private buildSubTitle(text: string): HTMLElement {
        const element = document.createElement("div");
        element.className = "otb-subtitle";
        element.textContent = text;
        return element;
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

    /** 单独层级模式：同步时一套，关闭同步时正文、大纲各一套 */
    private buildLevelBlock(): HTMLElement {
        const block = document.createElement("div");

        this.syncHintEl = this.buildHint("同步生效：以下设置同时作用于正文标题与侧边大纲标题。字号留空表示跟随主题。");
        block.appendChild(this.syncHintEl);
        block.appendChild(this.buildHint("字重就是粗细，400 常规、500 中等、600 半粗、700 粗体、800 特粗。"
            + "它依赖当前字体本身：很多字体只做了 400 和 700，选 500 / 600 / 800 会被系统就近替换，看起来就没变化。"));

        const bodyBlock = document.createElement("div");
        LEVELS.forEach((level) => {
            bodyBlock.append(this.buildLevelLine(level, this.config.body[level]));
        });
        block.appendChild(bodyBlock);

        const outlineBlock = document.createElement("div");
        outlineBlock.append(this.buildSubTitle("侧边大纲标题样式"));
        LEVELS.forEach((level) => {
            outlineBlock.append(this.buildLevelLine(level, this.config.outline[level]));
        });
        this.outlineBlockEl = outlineBlock;
        block.appendChild(outlineBlock);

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
            this.buildLabel("颜色"),
            this.buildColorInput(this.config.number, "#8b9099"),
            this.buildClearButton(this.config.number, "清空序号颜色，跟随标题颜色", ["color"]),
            this.buildLabel("字号"),
            this.buildSizeInput(this.config.number),
            this.buildClearButton(this.config.number, "清空序号字号，跟随标题字号", ["size"]),
        );

        container.append(line1, line2);
        this.numberBlockEl = container;
        return container;
    }

    // ── 设置面板 ──────────────────────────────────────────────

    private initSetting() {
        this.refreshers = [];
        this.modeRadios = [];
        this.batchBlockEl = null;
        this.levelBlockEl = null;
        this.syncHintEl = null;
        this.outlineBlockEl = null;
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

        // ⑤ 重置
        const reset = document.createElement("button");
        reset.className = "b3-button b3-button--outline fn__size200";
        reset.textContent = "重置全部设置";
        reset.addEventListener("click", () => this.resetAll());
        addItem({
            title: "重置全部设置",
            description: "恢复默认：两套标题样式全部跟随主题，关闭章节序号，保留顶栏按钮",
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
        const sync = this.config.syncStyle;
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
        if (this.syncHintEl) {
            this.syncHintEl.style.display = sync ? "" : "none";
        }
        if (this.outlineBlockEl) {
            this.outlineBlockEl.style.display = sync ? "none" : "";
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
            const outlineSet = this.config.syncStyle ? this.config.body : this.config.outline;
            parts.push(this.buildHeadingRules(this.config.body, "body"));
            parts.push(this.buildHeadingRules(outlineSet, "outline"));
        }
        parts.push(this.buildNumberRules());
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
            const size = normalizeSize(style.size);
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
        const declarations = [`content: attr(${NUM_ATTR}) "\\00a0";`];
        if (number.color) {
            declarations.push(`color: ${number.color} !important;`);
        }
        const size = normalizeSize(number.size);
        if (size) {
            declarations.push(`font-size: ${size} !important;`);
        }
        const bodySelector = `div.protyle-wysiwyg div[data-type="NodeHeading"] > [contenteditable][${NUM_ATTR}]${pseudo}`;
        const outlineSelector = [
            `#sidebar [data-type="sidebar-outline"] .b3-list-item__text[${NUM_ATTR}]${pseudo}`,
            `.sy__outline .b3-list-item__text[${NUM_ATTR}]${pseudo}`,
        ].join(",\n");
        return `${bodySelector} {\n  ${declarations.join("\n  ")}\n}\n\n`
            + `${outlineSelector} {\n  ${declarations.join("\n  ")}\n}`;
    }

    private applyStyle() {
        if (!this.styleEl || !this.styleEl.isConnected) {
            this.styleEl = document.createElement("style");
            this.styleEl.id = STYLE_ID;
            document.head.appendChild(this.styleEl);
        }
        // 面板样式常驻；标题样式与序号样式随总开关变化
        this.styleEl.textContent = PANEL_CSS + (this.config.enabled ? this.buildCss() : "");

        if (!this.config.enabled || !this.config.number.enabled) {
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

    private onDocChanged = () => {
        if (!this.config.enabled || !this.config.number.enabled) {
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
        if (!this.config.enabled || !this.config.number.enabled) {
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
            if (this.applyingNumbers || !this.config.enabled || !this.config.number.enabled) {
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
        if (!this.config.enabled || !this.config.number.enabled) {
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
        const entries: Array<{id: string; level: number}> = [];
        const docIds = this.collectDocIds();

        for (const docId of docIds) {
            try {
                const response: any = await fetchSyncPost("/api/outline/getDocOutline", {id: docId});
                if (response?.code !== 0 || !Array.isArray(response.data) || response.data.length === 0) {
                    continue;
                }
                this.collectOutlineEntries(response.data, entries);
            } catch (error) {
                console.warn("outline-title-beautify: 获取文档大纲失败", docId, error);
            }
        }

        if (entries.length > 0) {
            return this.numberEntries(entries, separator);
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

    /** 用标题级别栈把级别换算成实际嵌套深度，生成 1 / 1.1 / 1.1.1 */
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
}
