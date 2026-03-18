<template>
  <div class="app dark">
    <router-view />
  </div>
</template>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body, .app { height: 100%; background: #0a0a0f; color: #e0e0e0; font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; }
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.2); }

/* ─── Element Plus 全局暗色覆盖（弹窗、抽屉、确认框） ─── */
.el-dialog {
  --el-dialog-bg-color: #1a1a2e !important;
  background: #1a1a2e !important;
  border: 1px solid rgba(255,255,255,0.08) !important;
}
.el-dialog__header { border-bottom: 1px solid rgba(255,255,255,0.06); }
.el-dialog__title { color: #e0e0ea !important; }
.el-dialog__headerbtn .el-dialog__close { color: #8b8fa3 !important; }
.el-dialog__body { color: #d0d4e0 !important; }
.el-dialog__footer { border-top: 1px solid rgba(255,255,255,0.06); }

.el-drawer {
  --el-drawer-bg-color: #1a1a2e !important;
  background: #1a1a2e !important;
}
.el-drawer__header { color: #e0e0ea !important; border-bottom: 1px solid rgba(255,255,255,0.06); }
.el-drawer__body { color: #d0d4e0 !important; }

.el-message-box {
  --el-messagebox-bg-color: #1a1a2e !important;
  background: #1a1a2e !important;
  border: 1px solid rgba(255,255,255,0.1) !important;
}
.el-message-box__title { color: #e0e0ea !important; }
.el-message-box__message { color: #d0d4e0 !important; }
.el-message-box__content { color: #d0d4e0 !important; }
.el-message-box__btns .el-button--primary { background: linear-gradient(135deg, #ef4444, #f97316) !important; border: none !important; }
.el-message-box__btns .el-button--default { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.1) !important; color: #d0d4e0 !important; }

.el-overlay { background-color: rgba(0,0,0,0.6) !important; }

/* Element Plus 输入框全局暗色 */
.el-input__wrapper {
  background-color: rgba(255,255,255,0.04) !important;
  box-shadow: 0 0 0 1px rgba(255,255,255,0.1) inset !important;
}
.el-input__inner { color: #d0d4e0 !important; }
.el-input__wrapper:hover { box-shadow: 0 0 0 1px rgba(249,115,22,0.3) inset !important; }
.el-input__wrapper.is-focus { box-shadow: 0 0 0 1px rgba(249,115,22,0.5) inset !important; }
.el-textarea__inner {
  background-color: rgba(255,255,255,0.04) !important;
  color: #d0d4e0 !important;
  box-shadow: 0 0 0 1px rgba(255,255,255,0.1) inset !important;
}
.el-textarea__inner:focus { box-shadow: 0 0 0 1px rgba(249,115,22,0.5) inset !important; }

/* Element Plus 选择器暗色 */
.el-select__wrapper {
  background-color: rgba(255,255,255,0.04) !important;
  box-shadow: 0 0 0 1px rgba(255,255,255,0.1) inset !important;
}
.el-select-dropdown { background: #1a1a2e !important; border: 1px solid rgba(255,255,255,0.1) !important; }
.el-select-dropdown__item { color: #d0d4e0 !important; }
.el-select-dropdown__item.is-hovering { background: rgba(249,115,22,0.1) !important; }
.el-select-dropdown__item.is-selected { color: #f97316 !important; }

/* Element Plus 弹窗下拉菜单暗色 */
.el-popper { background: #1a1a2e !important; border: 1px solid rgba(255,255,255,0.1) !important; }
.el-popper__arrow::before { background: #1a1a2e !important; border-color: rgba(255,255,255,0.1) !important; }
.el-dropdown-menu { background: #1a1a2e !important; }
.el-dropdown-menu__item { color: #d0d4e0 !important; }
.el-dropdown-menu__item:hover { background: rgba(249,115,22,0.1) !important; color: #f97316 !important; }

/* Element Plus Slider / Switch 等控件 */
.el-slider__runway { background: rgba(255,255,255,0.08) !important; }
.el-slider__bar { background: linear-gradient(90deg, #ef4444, #f97316) !important; }
.el-slider__button { border-color: #f97316 !important; }

/* Tooltip - 覆盖 dark 模式下 is-dark 导致的白色背景 */
html.dark {
  --el-tooltip-bg-color: #1a1a2e;
  --el-tooltip-border-color: rgba(255,255,255,0.15);
  --el-tooltip-font-color: #fff;
}
.el-popper.is-dark,
.el-tooltip__popper,
.el-tooltip__popper.is-dark,
.el-tooltip__popper.is-light {
  background: #1a1a2e !important;
  color: #fff !important;
  border: 1px solid rgba(255,255,255,0.15) !important;
  font-size: 13px;
}
.el-popper.is-dark .el-popper__arrow::before,
.el-tooltip__popper .el-popper__arrow::before {
  background: #1a1a2e !important;
  border-color: rgba(255,255,255,0.15) !important;
}
</style>
