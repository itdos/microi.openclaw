/**
 * postinstall 脚本 —— npm install 完成后自动克隆 OpenClaw 到项目内部
 */
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const OPENCLAW_DIR = path.resolve(__dirname, '..', 'OpenClaw');
const REPO_URL = 'https://github.com/miaoxworld/OpenClaw.git';

function main() {
  // 已存在则跳过
  if (fs.existsSync(path.join(OPENCLAW_DIR, 'main.py'))) {
    console.log('✅ OpenClaw 目录已存在，跳过克隆');
    return;
  }

  // 检查 git 是否可用
  try {
    execSync('git --version', { stdio: 'ignore' });
  } catch {
    console.warn('⚠️  未检测到 Git，请先安装 Git 后手动克隆 OpenClaw：');
    console.warn(`   git clone ${REPO_URL} "${OPENCLAW_DIR}"`);
    return;
  }

  console.log('📥 正在克隆 OpenClaw 到项目内部 ...');
  try {
    execSync(`git clone "${REPO_URL}" "${OPENCLAW_DIR}"`, {
      stdio: 'inherit',
      timeout: 120_000, // 2 分钟超时
    });
    console.log('✅ OpenClaw 克隆完成');
  } catch (err) {
    console.error('❌ 克隆失败，请手动执行：');
    console.error(`   git clone ${REPO_URL} "${OPENCLAW_DIR}"`);
  }
}

main();
