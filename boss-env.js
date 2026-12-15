// 运行环境标记。
// 用静态服务器（开发预览，如 8123 端口）打开时用这份默认值；
// 由本机后端打开时（一键安装模式，http://127.0.0.1:8000），后端会返回动态版本：
//   BOSS_SERVED_BY_BACKEND = true，API 直接走当前地址，并隐藏行业模板切换。
window.BOSS_SERVED_BY_BACKEND = false;
