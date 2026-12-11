import { Plugin, Setting } from "siyuan";

interface IPluginConfig {
    /** 总开关 */
    enabled: boolean;
    /** 只对 h1、h2 加粗 */
    onlyH12: boolean;
    /** 字重 */
    weight: string;
    /** 是否使用自定义颜色 */
    customColor: boolean;
    /** 自定义颜色 */
    color: string;
}

const STORAGE_NAME = "settings.json";
const STYLE_ID = "outline-bold-title-style";

const DEFAULT_CONFIG: IPluginConfig = {
    enabled: true,
    onlyH12: false,
    weight: "600",
    customColor: false,
    color: "#d23f31",
};

const WEIGHT_OPTIONS: Array<[string, string]> = [
    ["400", "400 常规"],
    ["500", "500 中等"],
    ["600", "600 半粗"],
    ["700", "700 粗体"],
    ["800", "800 特粗"],
];

export default class OutlineBoldTitle extends Plugin {
    private config: IPluginConfig = {...DEFAULT_CONFIG};
    private styleEl: HTMLStyleElement | null = null;

    async onload() {
        await this.loadConfig();
        this.initSetting();
        this.applyStyle();
    }

    onunload() {
        this.removeStyle();
    }

    async onDataChanged() {
        await this.loadConfig();
        this.applyStyle();
    }

    // ── 配置读写 ──────────────────────────────────────────────

    private async loadConfig() {
        try {
            const saved = await this.loadData(STORAGE_NAME);
            if (saved && typeof saved === "object") {
                this.config = {...DEFAULT_CONFIG, ...saved};
            }
        } catch (error) {
            console.warn("outline-bold-title: 读取配置失败", error);
        }
    }

    private async saveConfig() {
        try {
            await this.saveData(STORAGE_NAME, this.config);
        } catch (error) {
            console.warn("outline-bold-title: 保存配置失败", error);
        }
    }

    // ── 设置面板 ──────────────────────────────────────────────

    private createSwitch(value: boolean, onChange: (value: boolean) => void): HTMLInputElement {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.className = "b3-switch fn__flex-center";
        input.checked = value;
        input.addEventListener("change", () => {
            onChange(input.checked);
        });
        return input;
    }

    private initSetting() {
        this.setting = new Setting({});

        // 1. 总开关
        this.setting.addItem({
            title: "启用大纲标题加粗",
            description: "关闭后大纲恢复思源默认样式，不影响笔记正文",
            actionElement: this.createSwitch(this.config.enabled, (value) => {
                this.config.enabled = value;
                this.applyStyle();
                void this.saveConfig();
            }),
        });

        // 2. 只对 h1 / h2 生效
        this.setting.addItem({
            title: "只加粗一级、二级标题",
            description: "开启后仅 h1、h2 的条目加粗，h3~h6 保持原样",
            actionElement: this.createSwitch(this.config.onlyH12, (value) => {
                this.config.onlyH12 = value;
                this.applyStyle();
                void this.saveConfig();
            }),
        });

        // 3. 字重
        const weightSelect = document.createElement("select");
        weightSelect.className = "b3-select fn__size200";
        WEIGHT_OPTIONS.forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            weightSelect.appendChild(option);
        });
        weightSelect.value = this.config.weight;
        weightSelect.addEventListener("change", () => {
            this.config.weight = weightSelect.value;
            this.applyStyle();
            void this.saveConfig();
        });
        this.setting.addItem({
            title: "加粗字重",
            description: "400 为常规，数值越大越粗；一般 600 比较自然",
            actionElement: weightSelect,
        });

        // 4. 自定义颜色
        const colorWrap = document.createElement("div");
        colorWrap.className = "fn__flex";
        colorWrap.style.cssText = "gap:8px;align-items:center;justify-content:flex-end;";

        const colorInput = document.createElement("input");
        colorInput.type = "color";
        colorInput.value = this.config.color;
        colorInput.disabled = !this.config.customColor;
        colorInput.style.cssText = "width:44px;height:28px;padding:0 2px;border:1px solid var(--b3-border-color);border-radius:4px;background:transparent;";
        colorInput.addEventListener("input", () => {
            this.config.color = colorInput.value;
            this.applyStyle();
        });
        colorInput.addEventListener("change", () => {
            this.config.color = colorInput.value;
            this.applyStyle();
            void this.saveConfig();
        });

        const colorSwitch = this.createSwitch(this.config.customColor, (value) => {
            this.config.customColor = value;
            colorInput.disabled = !value;
            this.applyStyle();
            void this.saveConfig();
        });

        colorWrap.appendChild(colorSwitch);
        colorWrap.appendChild(colorInput);

        this.setting.addItem({
            title: "使用自定义颜色",
            description: "关闭时沿用当前主题的文字颜色",
            actionElement: colorWrap,
        });
    }

    // ── 样式注入 ──────────────────────────────────────────────

    private buildCss(): string {
        const config = this.config;
        if (!config.enabled) {
            return "";
        }

        const selector = config.onlyH12
            ? `.sy__outline .b3-list-item[data-subtype="h1"] .b3-list-item__text,
.sy__outline .b3-list-item[data-subtype="h2"] .b3-list-item__text`
            : ".sy__outline .b3-list-item__text";

        const rules = [`font-weight: ${config.weight};`];
        if (config.customColor) {
            rules.push(`color: ${config.color};`);
        }

        return `${selector} {
  ${rules.join("\n  ")}
}
`;
    }

    private applyStyle() {
        if (!this.styleEl || !this.styleEl.isConnected) {
            this.styleEl = document.createElement("style");
            this.styleEl.id = STYLE_ID;
            document.head.appendChild(this.styleEl);
        }
        this.styleEl.textContent = this.buildCss();
    }

    private removeStyle() {
        if (this.styleEl) {
            this.styleEl.remove();
            this.styleEl = null;
        }
        const existed = document.getElementById(STYLE_ID);
        if (existed) {
            existed.remove();
        }
    }
}
