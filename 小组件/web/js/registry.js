/* 组件注册表。
 * 之后要加新组件时，新建一个脚本并调用 DeskWidgets.register，不要改宿主。
 *
 * definition = {
 *   id: string,                     唯一 id
 *   title: string,                  控制面板上的名称
 *   description: string,            一行说明
 *   defaultPlacement: { x, y, width },
 *   preferredSize(viewport) => { width, height },  可选。viewport 为 { width, height }
 *   initialData: () => object,      该组件自己的持久化数据
 *   mount(body, actions, ctx) => { destroy() }
 * }
 *
 * ctx = {
 *   getData(),                      读取这份数据（已保证是对象）
 *   setData(next),                  整体替换并写入磁盘
 *   patchData(partial),             浅合并后写入磁盘
 *   isLocked(),
 *   onLockChange(fn),
 *   relayout(),                     尺寸或位置变了之后通知宿主更新点击区域
 *   refit(),                        首选尺寸变了（例如折叠）时重新适配并夹紧位置
 *   reveal(),                       若这张卡片被隐藏，则重新显示，并同步控制面板上的开关
 *   pickTextFile(),                 系统文件框，返回文本；取消时返回空字符串
 * }
 */
(function (root) {
  const registry = [];

  function register(definition) {
    if (!definition || !definition.id || typeof definition.mount !== "function") {
      throw new Error("组件定义不完整");
    }
    const exists = registry.some(function (item) {
      return item.id === definition.id;
    });
    if (exists) throw new Error("组件 id 重复: " + definition.id);
    registry.push(definition);
    return definition;
  }

  root.DeskWidgets = {
    register: register,
    all: function () {
      return registry.slice();
    },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
