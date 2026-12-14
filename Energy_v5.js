// ==UserScript==
// @name         Energy
// @namespace    https://github.com/IcegnawerTest/Catwar_mods
// @version      v5
// @description  В боережиме выводит показатель процентов энергии стрелы на модельки игроков
// @author       Идея - Громохват 1673040, улучшено Крутой Яр 1689423.
// @match        https://catwar.su/cw3/
// @match        https://catwar.net/cw3/
// @icon         https://www.google.com/s2/favicons?sz=64&domain=catwar.su
// @license      MIT
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const SETTINGS_KEY = 'Energy_settings';
    const DEATHS_KEY = 'Energy_deaths';
    const SKULLS_KEY = 'Energy_skulls';

    const DEFAULT_SETTINGS = {
        showDeaths: false,
        deathMode: 'counter',
        updateInterval: 16,
        skullResetPercent: 100,
        fontSize: 8,
        aliveBackgroundOpacity: 19,
        aliveBackgroundColor: '#6BCF7F',
        deadBackgroundOpacity: 19,
        deadBackgroundColor: '#DC143C'
    };

    const INTERVALS = [16, 100];
    const DEATH_MODES = ['counter', 'skull'];

    let settings = { ...DEFAULT_SETTINGS };
    let deathStates = new Map();
    let skullStates = new Map();
    let app = null;
    let timer = null;

    const lastDisplay = new WeakMap();

    try {
        const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));

        if (saved && typeof saved === 'object') {
            settings.showDeaths = saved.showDeaths === true;

            if (DEATH_MODES.includes(saved.deathMode)) {
                settings.deathMode = saved.deathMode;
            }

            if (INTERVALS.includes(Number(saved.updateInterval))) {
                settings.updateInterval = Number(saved.updateInterval);
            }

            const resetPercent = Number(saved.skullResetPercent);

            if (
                Number.isInteger(resetPercent) &&
                resetPercent >= 1 &&
                resetPercent <= 100
            ) {
                settings.skullResetPercent = resetPercent;
            }

            const fontSize = Number(saved.fontSize);

            if (
                Number.isFinite(fontSize) &&
                fontSize >= 6 &&
                fontSize <= 20
            ) {
                settings.fontSize = fontSize;
            }

            // Совместимость со старыми настройками.
            const oldBackgroundOpacity = Number(saved.backgroundOpacity);
            const oldDeadColor = saved.zeroEnergyColor;

            const aliveBackgroundOpacity = Number(
                saved.aliveBackgroundOpacity ?? oldBackgroundOpacity
            );

            if (
                Number.isInteger(aliveBackgroundOpacity) &&
                aliveBackgroundOpacity >= 0 &&
                aliveBackgroundOpacity <= 100
            ) {
                settings.aliveBackgroundOpacity = aliveBackgroundOpacity;
            }

            const deadBackgroundOpacity = Number(
                saved.deadBackgroundOpacity ?? oldBackgroundOpacity
            );

            if (
                Number.isInteger(deadBackgroundOpacity) &&
                deadBackgroundOpacity >= 0 &&
                deadBackgroundOpacity <= 100
            ) {
                settings.deadBackgroundOpacity = deadBackgroundOpacity;
            }

            const aliveBackgroundColor = saved.aliveBackgroundColor;

            if (
                typeof aliveBackgroundColor === 'string' &&
                /^#[0-9a-fA-F]{6}$/.test(aliveBackgroundColor)
            ) {
                settings.aliveBackgroundColor = aliveBackgroundColor;
            }

            const deadBackgroundColor =
                saved.deadBackgroundColor ?? oldDeadColor;

            if (
                typeof deadBackgroundColor === 'string' &&
                /^#[0-9a-fA-F]{6}$/.test(deadBackgroundColor)
            ) {
                settings.deadBackgroundColor = deadBackgroundColor;
            }
        }
    } catch (e) {}

    try {
        const saved = JSON.parse(localStorage.getItem(DEATHS_KEY));

        if (saved && typeof saved === 'object') {
            deathStates = new Map(
                Object.entries(saved)
                    .filter(([id, data]) =>
                        /^\d+$/.test(id) &&
                        data &&
                        Number.isFinite(data.deaths) &&
                        data.deaths >= 0
                    )
                    .map(([id, data]) => [
                        Number(id),
                        {
                            deaths: Math.floor(data.deaths),
                            wasZero: data.wasZero === true
                        }
                    ])
            );
        }
    } catch (e) {}

    try {
        const saved = JSON.parse(localStorage.getItem(SKULLS_KEY));

        if (Array.isArray(saved)) {
            skullStates = new Map(
                saved
                    .filter(entry =>
                        Array.isArray(entry) &&
                        /^\d+$/.test(String(entry[0])) &&
                        (entry[1] === true || entry[1] === false)
                    )
                    .map(([id, value]) => [Number(id), value])
            );
        }
    } catch (e) {}

    function saveSettings(value = settings) {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
        } catch (e) {}
    }

    function saveDeaths() {
        try {
            localStorage.setItem(
                DEATHS_KEY,
                JSON.stringify(Object.fromEntries(deathStates))
            );
        } catch (e) {}
    }

    function saveSkulls() {
        try {
            localStorage.setItem(
                SKULLS_KEY,
                JSON.stringify([...skullStates])
            );
        } catch (e) {}
    }

    function getVueApp() {
        if (app?.field?.cats) return app;

        app = document.querySelector('#app')?.__vue__ || null;

        return app;
    }

    function createTag(cat) {
        const div = document.createElement('div');

        div.className = 'arrow_show';

        div.style.cssText = `
            position: absolute;
            bottom: -22px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 100;
            pointer-events: none;
        `;

        cat.style.position = 'relative';
        cat.appendChild(div);

        return div;
    }

    function getBackgroundGradient(color, opacity) {
        const r = parseInt(color.slice(1, 3), 16);
        const g = parseInt(color.slice(3, 5), 16);
        const b = parseInt(color.slice(5, 7), 16);
        const rgba = `rgba(${r}, ${g}, ${b}, ${opacity / 100})`;

        return `linear-gradient(135deg, ${rgba} 0%, ${rgba} 100%)`;
    }

    function createSettingsUI() {
        const nav = document.querySelector('.game-topbar-nav');
        const originalButton = nav?.querySelector('a.game-topbar-settings');

        if (!nav || !originalButton || !document.body) return;

        let button = document.getElementById('aev-settings-button');

        if (button?.parentElement === nav) return;

        button?.remove();

        button = document.createElement('button');
        button.id = 'aev-settings-button';
        button.type = 'button';
        button.textContent = '⚡';
        button.title = 'Настройки Energy mod';
        button.setAttribute('aria-label', 'Energy mod');

        button.style.cssText = `
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 36px !important;
            height: 36px !important;
            min-width: 36px !important;
            padding: 0 !important;
            margin: 0 4px !important;
            border: none !important;
            background: transparent !important;
            color: inherit !important;
            font-size: 19px !important;
            cursor: pointer !important;
            flex-shrink: 0 !important;
        `;

        originalButton.insertAdjacentElement('afterend', button);

        if (!document.getElementById('aev-style')) {
            const style = document.createElement('style');
            style.id = 'aev-style';

            style.textContent = `
                #aev-settings-button:hover {
                    opacity: 0.7;
                }

                #aev-overlay {
                    position: fixed;
                    inset: 0;
                    z-index: 1000000;
                    display: none;
                    align-items: center;
                    justify-content: center;
                    background: rgba(0,0,0,0.65);
                }

                #aev-window {
                    width: 360px;
                    transition: width 0.15s ease;
                    max-width: calc(100vw - 30px);
                    max-height: 90vh;
                    overflow-y: auto;
                    padding: 18px;
                    box-sizing: border-box;
                    color: #eee;
                    background: #292929;
                    border: 1px solid #555;
                    border-radius: 8px;
                    box-shadow: 0 5px 25px rgba(0,0,0,0.5);
                    font-size: 14px;
                }

                #aev-window h3 {
                    margin: 0 0 18px;
                    font-size: 17px;
                    text-align: center;
                }

                .aev-option {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 12px;
                    margin: 10px 0 0 0;
                }

                .aev-option select {
                    max-width: 190px;
                    padding: 6px;
                    color: #eee;
                    background: #414141;
                    border: 1px solid #666;
                    border-radius: 4px;
                }

                .aev-option input[type="checkbox"] {
                    width: 17px;
                    height: 17px;
                    cursor: pointer;
                }

                #aev-skull-reset {
                    width: 65px;
                    padding: 6px;
                    color: #eee;
                    background: #414141;
                    border: 1px solid #666;
                    border-radius: 4px;
                }

                #aev-window.aev-styling-open {
                    width: 690px;
                }

                .aev-section-title {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    margin: 20px 0 10px;
                    padding-bottom: 6px;
                    border-bottom: 1px solid #555;
                    font-weight: bold;
                    color: #ddd;
                    cursor: pointer;
                    user-select: none;
                }

                .aev-section-title::after {
                    content: '＋';
                    color: #aaa;
                    font-size: 16px;
                }

                #aev-window.aev-styling-open .aev-section-title::after {
                    content: '−';
                }

                #aev-styling-content {
                    display: none;
                    grid-template-columns: minmax(0, 1fr) 150px;
                    gap: 18px;
                    align-items: start;
                }

                #aev-window.aev-styling-open #aev-styling-content {
                    display: grid;
                }

                #aev-styling-controls .aev-option {
                    gap: 8px;
                }

                .aev-range-control {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    width: 145px;
                    flex-shrink: 0;
                }

                .aev-range-control input[type="range"] {
                    width: 105px;
                    min-width: 0;
                    cursor: pointer;
                }

                .aev-range-value {
                    min-width: 28px;
                    text-align: right;
                    color: #ddd;
                    font-variant-numeric: tabular-nums;
                }

                #aev-preview-list {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 18px;
                    width: 150px;
                    padding-top: 12px;
                }

                .aev-preview-item {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 6px;
                    color: #bbb;
                    font-size: 11px;
                }

                .aev-preview-pill {
                    color: #fff;
                    text-align: center;
                    padding: 1px 3px;
                    font-weight: bold;
                    box-shadow: 0 2px 6px rgba(0,0,0,0.3);
                    border: 1px solid rgba(255,255,255,0.3);
                    white-space: nowrap;
                    text-shadow: 0 1px 2px rgba(0,0,0,0.3);
                    min-width: 30px;
                }

                #aev-alive-color,
                #aev-dead-color {
                    width: 42px;
                    height: 30px;
                    padding: 2px;
                    background: #414141;
                    border: 1px solid #666;
                    border-radius: 4px;
                    cursor: pointer;
                }

                #aev-font-size {
                    width: 105px;
                    cursor: pointer;
                }

                #aev-save {
                    display: block;
                    width: 100%;
                    margin-top: 20px;
                    padding: 9px;
                    color: white;
                    background: #367b50;
                    border: 1px solid #57946b;
                    border-radius: 5px;
                    cursor: pointer;
                }

                #aev-save:hover {
                    background: #438d5e;
                }

                #aev-close {
                    display: block;
                    width: 100%;
                    margin-top: 8px;
                    padding: 8px;
                    color: white;
                    background: #505050;
                    border: 1px solid #777;
                    border-radius: 5px;
                    cursor: pointer;
                }

                #aev-close:hover {
                    background: #666;
                }

                #aev-reset-deaths {
                    margin-left: 4px;
                    min-width: 28px;
                    padding: 2px 7px;
                    cursor: pointer;
                }

                .aev-help-button {
                    padding: 0;
                    margin-left: 4px;
                    border: none;
                    background: none;
                    color: #888;
                    cursor: pointer;
                }

                .aev-help-button:hover {
                    color: #fff;
                }

                .aev-help-content {
                    padding: 2px 2px;
                    color: #aaa;
                    background: rgba(0, 0, 0, 0.2);
                    border-radius: 4px;
                    font-size: 9pt;
                }
            `;

            document.head.appendChild(style);
        }

        let overlay = document.getElementById('aev-overlay');

        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'aev-overlay';

            overlay.innerHTML = `
<div id="aev-window">
    <h3>Настройки мода</h3>

    <label class="aev-option">
        <span>
            Счётчик выбивов энки
        </span>
        <input type="checkbox" id="aev-deaths">
    </label>
    <div class="aev-help-content" id="aev-help-deaths">
        В табло боережима добавится кнопка сброса ↺
    </div>

    <label class="aev-option" id="aev-death-mode-option">
        <span>
            Вариант счётчика
        </span>
        <select id="aev-death-mode">
            <option value="counter">Счётчик выбивов, числа</option>
            <option value="skull">1 выбив, череп</option>
        </select>
    </label>

    <label class="aev-option" id="aev-skull-reset-option">
        <span>
            Сбрасывать счетчик при отрегене энергии=
        </span>
        <input type="number" id="aev-skull-reset"
            min="1" max="100" step="1" value="100">
    </label>

    <label class="aev-option">
        <span>
            Частота обновления
            <button type="button" class="aev-help-button" data-help="aev-help-interval">(?)</button>
        </span>
        <select id="aev-interval">
            <option value="16">16 мс</option>
            <option value="100">100 мс</option>
        </select>
    </label>
    <div class="aev-help-content" id="aev-help-interval" hidden>
        Определяет частоту обновления показателя энергии.
    </div>

    <div class="aev-section-title" id="aev-styling-toggle" role="button" tabindex="0" aria-expanded="false">
        Стилизация показателя энергии
    </div>

    <div id="aev-styling-content">
        <div id="aev-styling-controls">
            <label class="aev-option">
                <span>Размер текста (от 6 до 20px)</span>
                <span class="aev-range-control">
                    <input type="range" id="aev-font-size" min="6" max="20" step="1" value="8">
                    <output class="aev-range-value" id="aev-font-size-value">8</output>
                </span>
            </label>

            <div class="aev-section-title" style="margin-top:16px;cursor:default">
                Цвет энергии
            </div>

            <label class="aev-option">
                <span>Цвет фона</span>
                <input type="color" id="aev-alive-color" value="#6BCF7F">
            </label>

            <label class="aev-option">
                <span>Прозрачность фона</span>
                <span class="aev-range-control">
                    <input type="range" id="aev-alive-opacity" min="0" max="100" step="1" value="19">
                    <output class="aev-range-value" id="aev-alive-opacity-value">19</output>
                </span>
            </label>

            <div class="aev-section-title" style="margin-top:16px;cursor:default">
                Фон при выбиве энергии
            </div>

            <label class="aev-option">
                <span>Цвет фона</span>
                <input type="color" id="aev-dead-color" value="#DC143C">
            </label>

            <label class="aev-option">
                <span>Прозрачность фона</span>
                <span class="aev-range-control">
                    <input type="range" id="aev-dead-opacity" min="0" max="100" step="1" value="19">
                    <output class="aev-range-value" id="aev-dead-opacity-value">19</output>
                </span>
            </label>
        </div>

        <div id="aev-preview-list">
            <div class="aev-preview-item">
                <span>Энергия 1% - 100%</span>
                <div class="aev-preview-pill" id="aev-preview-alive">⚡ 100%</div>
            </div>
            <div class="aev-preview-item">
                <span>Энергия выбита</span>
                <div class="aev-preview-pill" id="aev-preview-dead">💀 0%</div>
            </div>
        </div>
    </div>

    <button id="aev-save">Сохранить и обновить</button>
    <button id="aev-close">Закрыть</button>
</div>
            `;

            document.body.appendChild(overlay);

            function updatePreview() {
                const fontSize = Number(
                    overlay.querySelector('#aev-font-size').value
                );

                const aliveColor =
                    overlay.querySelector('#aev-alive-color').value;

                const aliveOpacity = Number(
                    overlay.querySelector('#aev-alive-opacity').value
                );

                const deadColor =
                    overlay.querySelector('#aev-dead-color').value;

                const deadOpacity = Number(
                    overlay.querySelector('#aev-dead-opacity').value
                );

                const alivePreview =
                    overlay.querySelector('#aev-preview-alive');

                const deadPreview =
                    overlay.querySelector('#aev-preview-dead');

                alivePreview.style.fontSize = `${fontSize}px`;
                deadPreview.style.fontSize = `${fontSize}px`;

                alivePreview.style.background =
                    getBackgroundGradient(aliveColor, aliveOpacity);

                deadPreview.style.background =
                    getBackgroundGradient(deadColor, deadOpacity);

                overlay.querySelector('#aev-font-size-value').textContent =
                    fontSize;

                overlay.querySelector('#aev-alive-opacity-value').textContent =
                    aliveOpacity;

                overlay.querySelector('#aev-dead-opacity-value').textContent =
                    deadOpacity;
            }

            overlay._aevUpdatePreview = updatePreview;

            const stylingToggle =
                overlay.querySelector('#aev-styling-toggle');

            const settingsWindow =
                overlay.querySelector('#aev-window');

            function toggleStyling() {
                const isOpen =
                    settingsWindow.classList.toggle('aev-styling-open');

                stylingToggle.setAttribute(
                    'aria-expanded',
                    String(isOpen)
                );

                if (isOpen) updatePreview();
            }

            stylingToggle.addEventListener('click', toggleStyling);

            stylingToggle.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toggleStyling();
                }
            });

            [
                'aev-font-size',
                'aev-alive-color',
                'aev-alive-opacity',
                'aev-dead-color',
                'aev-dead-opacity'
            ].forEach(id => {
                overlay.querySelector(`#${id}`).addEventListener(
                    'input',
                    updatePreview
                );
            });

            overlay.querySelectorAll('.aev-help-button').forEach(helpButton => {
                helpButton.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();

                    const helpContent =
                        document.getElementById(helpButton.dataset.help);

                    if (helpContent) {
                        helpContent.hidden = !helpContent.hidden;
                    }
                });
            });

            const deathsCheckbox = overlay.querySelector('#aev-deaths');
            const deathMode = overlay.querySelector('#aev-death-mode');

            const deathModeOption =
                overlay.querySelector('#aev-death-mode-option');

            const skullResetOption =
                overlay.querySelector('#aev-skull-reset-option');

            function updateDeathOptions() {
                deathModeOption.style.display =
                    deathsCheckbox.checked ? 'flex' : 'none';

                skullResetOption.style.display =
                    deathsCheckbox.checked && deathMode.value === 'skull'
                        ? 'flex'
                        : 'none';

                if (!deathsCheckbox.checked) {
                    overlay.querySelector('#aev-help-mode').hidden = true;
                    overlay.querySelector('#aev-help-reset').hidden = true;
                } else if (deathMode.value !== 'skull') {
                    overlay.querySelector('#aev-help-reset').hidden = true;
                }
            }

            deathsCheckbox.addEventListener('change', updateDeathOptions);
            deathMode.addEventListener('change', updateDeathOptions);

            overlay.querySelector('#aev-close').addEventListener('click', () => {
                overlay.style.display = 'none';
            });

            overlay.addEventListener('click', e => {
                if (e.target === overlay) {
                    overlay.style.display = 'none';
                }
            });

            overlay.querySelector('#aev-save').addEventListener('click', () => {
                const resetPercent = Number(
                    overlay.querySelector('#aev-skull-reset').value
                );

                const fontSize = Number(
                    overlay.querySelector('#aev-font-size').value
                );

                const aliveBackgroundOpacity = Number(
                    overlay.querySelector('#aev-alive-opacity').value
                );

                const deadBackgroundOpacity = Number(
                    overlay.querySelector('#aev-dead-opacity').value
                );

                const aliveBackgroundColor =
                    overlay.querySelector('#aev-alive-color').value;

                const deadBackgroundColor =
                    overlay.querySelector('#aev-dead-color').value;

                if (
                    !Number.isInteger(resetPercent) ||
                    resetPercent < 1 ||
                    resetPercent > 100
                ) return;

                if (
                    !Number.isFinite(fontSize) ||
                    fontSize < 6 ||
                    fontSize > 20
                ) return;

                if (![aliveBackgroundOpacity, deadBackgroundOpacity].every(value =>
                    Number.isInteger(value) && value >= 0 && value <= 100
                )) return;

                if (
                    !/^#[0-9a-fA-F]{6}$/.test(aliveBackgroundColor) ||
                    !/^#[0-9a-fA-F]{6}$/.test(deadBackgroundColor)
                ) return;

                const newSettings = {
                    showDeaths: deathsCheckbox.checked,
                    deathMode: deathMode.value,
                    updateInterval: Number(
                        overlay.querySelector('#aev-interval').value
                    ),
                    skullResetPercent: resetPercent,
                    fontSize,
                    aliveBackgroundOpacity,
                    aliveBackgroundColor,
                    deadBackgroundOpacity,
                    deadBackgroundColor
                };

                if (
                    !INTERVALS.includes(newSettings.updateInterval) ||
                    !DEATH_MODES.includes(newSettings.deathMode)
                ) return;

                saveSettings(newSettings);
                location.reload();
            });

            document.addEventListener('keydown', e => {
                if (e.key === 'Escape' && overlay.style.display === 'flex') {
                    overlay.style.display = 'none';
                }
            });
        }

        button.addEventListener('click', () => {
            const deathsCheckbox = overlay.querySelector('#aev-deaths');
            const deathMode = overlay.querySelector('#aev-death-mode');

            deathsCheckbox.checked = settings.showDeaths;
            deathMode.value = settings.deathMode;

            overlay.querySelector('#aev-interval').value =
                settings.updateInterval;

            overlay.querySelector('#aev-skull-reset').value =
                settings.skullResetPercent;

            overlay.querySelector('#aev-font-size').value =
                settings.fontSize;

            overlay.querySelector('#aev-alive-opacity').value =
                settings.aliveBackgroundOpacity;

            overlay.querySelector('#aev-alive-color').value =
                settings.aliveBackgroundColor;

            overlay.querySelector('#aev-dead-opacity').value =
                settings.deadBackgroundOpacity;

            overlay.querySelector('#aev-dead-color').value =
                settings.deadBackgroundColor;

            if (
                overlay.querySelector('#aev-window')
                    .classList.contains('aev-styling-open')
            ) {
                overlay._aevUpdatePreview?.();
            }

            overlay.querySelector('#aev-death-mode-option').style.display =
                settings.showDeaths ? 'flex' : 'none';

            overlay.querySelector('#aev-skull-reset-option').style.display =
                settings.showDeaths && settings.deathMode === 'skull'
                    ? 'flex'
                    : 'none';

            overlay.style.display = 'flex';
        });
    }

    function createResetButton() {
        const controls = document.querySelector('.fight-panel-controls');
        const blockButton = controls?.querySelector('#block');

        if (!controls || !blockButton) return;

        let button = document.getElementById('aev-reset-deaths');

        if (button?.parentElement === controls) {
            button.hidden = !settings.showDeaths;
            return;
        }

        button?.remove();

        button = document.createElement('button');
        button.id = 'aev-reset-deaths';
        button.type = 'button';
        button.className = 'ui-btn ui-btn--tiny ui-btn--primary';
        button.textContent = '↺';
        button.title = 'Сбросить счётчик Energy';
        button.hidden = !settings.showDeaths;

        button.addEventListener('click', () => {
            for (const data of deathStates.values()) {
                data.deaths = 0;
            }

            saveDeaths();
            skullStates.clear();

            const cats = getVueApp()?.field?.cats;

            if (cats) {
                for (const [id, catData] of Object.entries(cats)) {
                    const catId = Number(id);
                    const energy = Number(catData?.energy);

                    if (
                        Number.isSafeInteger(catId) &&
                        Number.isFinite(energy) &&
                        energy <= 0
                    ) {
                        skullStates.set(catId, false);
                    }
                }
            }

            saveSkulls();

            document.querySelectorAll('.arrow_show').forEach(indicator => {
                lastDisplay.delete(indicator.parentNode);
            });
        });

        blockButton.insertAdjacentElement('afterend', button);
    }

    function updateDeathCounter(catId, percent) {
        let data = deathStates.get(catId);

        if (!data) {
            data = {
                deaths: 0,
                wasZero: percent === 0
            };

            deathStates.set(catId, data);
            saveDeaths();

            return data;
        }

        const isZero = percent === 0;

        if (isZero && !data.wasZero) {
            data.deaths++;
            data.wasZero = true;
            saveDeaths();
        } else if (!isZero && data.wasZero) {
            data.wasZero = false;
            saveDeaths();
        }

        return data;
    }

    function updateSkull(catId, percent) {
        const state = skullStates.get(catId);

        if (state === false) {
            if (percent > 0) {
                skullStates.delete(catId);
                saveSkulls();
            }

            return false;
        }

        if (percent === 0 && state !== true) {
            skullStates.set(catId, true);
            saveSkulls();
        } else if (
            percent >= settings.skullResetPercent &&
            state === true
        ) {
            skullStates.delete(catId);
            saveSkulls();
        }

        return skullStates.get(catId) === true;
    }

    function mainLoop() {
        createSettingsUI();
        createResetButton();

        const vue = getVueApp();

        if (!vue?.field?.cats) return;

        const arrows = document.getElementsByClassName('arrow_green');
        const allIndicators = document.querySelectorAll('.arrow_show');

        const activeCats = new Set();

        for (const arrow of arrows) {
            try {
                const cat = arrow.parentNode
                    ?.parentNode?.parentNode
                    ?.parentNode?.parentNode
                    ?.parentNode;

                if (!cat) continue;

                const arrowRoot = arrow.closest('[id^="arrow"]');

                if (!arrowRoot) continue;

                const catId = Number(arrowRoot.id.replace('arrow', ''));

                if (!Number.isSafeInteger(catId)) continue;

                const catData = vue.field.cats[catId];

                if (!catData) continue;

                const energy = Number(catData.energy);

                if (!Number.isFinite(energy)) continue;

                const percent = Math.round(
                    Math.max(0, Math.min(1, energy)) * 10000
                ) / 100;

                activeCats.add(cat);

                let deathText = '';

                if (settings.showDeaths) {
                    if (settings.deathMode === 'counter') {
                        const deathData = updateDeathCounter(catId, percent);

                        if (deathData.deaths > 0) {
                            deathText = `(${deathData.deaths})`;
                        }
                    } else if (settings.deathMode === 'skull') {
                        if (updateSkull(catId, percent)) {
                            deathText = '(☠️)';
                        }
                    }
                }

                let div = cat.querySelector('.arrow_show');

                if (!div) {
                    div = createTag(cat);
                    lastDisplay.delete(cat);
                }

                const energyIcon = percent === 0 ? '💀' : '⚡';

                const displayText =
                    `${deathText}${deathText ? ' ' : ''}${energyIcon} ${percent}%`;

                if (
                    lastDisplay.get(cat) === displayText &&
                    div.firstElementChild?.textContent === displayText
                ) {
                    continue;
                }

                lastDisplay.set(cat, displayText);

                const backgroundColor = percent === 0
                    ? settings.deadBackgroundColor
                    : settings.aliveBackgroundColor;

                const backgroundOpacity = percent === 0
                    ? settings.deadBackgroundOpacity
                    : settings.aliveBackgroundOpacity;

                let content = div.firstElementChild;

                if (!content) {
                    content = document.createElement('div');

                    content.style.cssText = `
                        color: #FFFFFF;
                        text-align: center;
                        padding: 0;
                        position: relative;
                        margin-bottom: 45pt;
                        z-index: 10;
                        font-weight: bold;
                        box-shadow: 0 2px 6px rgba(0,0,0,0.3);
                        border: 1px solid rgba(255,255,255,0.3);
                        white-space: nowrap;
                        text-shadow: 0 1px 2px rgba(0,0,0,0.3);
                        min-width: 30px;
                    `;

                    div.appendChild(content);
                }

                content.style.fontSize = `${settings.fontSize}px`;

                content.style.background = getBackgroundGradient(
                    backgroundColor,
                    backgroundOpacity
                );

                content.textContent = displayText;

            } catch (e) {
                continue;
            }
        }

        allIndicators.forEach(indicator => {
            const cat = indicator.parentNode;

            if (!activeCats.has(cat)) {
                indicator.remove();
                lastDisplay.delete(cat);
            }
        });
    }

    function stopLoop() {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    }

    function restartLoop() {
        stopLoop();

        function tick() {
            mainLoop();
            timer = setTimeout(tick, settings.updateInterval);
        }

        tick();
    }

    const topbarObserver = new MutationObserver(() => {
        createSettingsUI();
        createResetButton();
    });

    topbarObserver.observe(document.documentElement, {
        childList: true,
        subtree: true
    });

    createSettingsUI();
    createResetButton();
    restartLoop();

})();
