import { describe, expect, it } from 'vitest';
import { classifyRequirementIntent } from '../state-machine/relay-rules.js';

describe('Q-09 Lite vs Full intent routing', () => {
  it.each([
    '调整权限弹窗的间距',
    '修改平台首页标题文案',
    '改一下系统设置页的错别字',
    '把设置页「同步」按钮颜色改成蓝色',
    'Fix typo in README',
    'Update the settings icon color',
  ])('routes small UI tweak %s to lite', (title) => {
    expect(classifyRequirementIntent(title).tier).toBe('lite');
  });

  it.each([
    'Add OAuth login and payment integration',
    'Build a blog with user accounts and comments',
    'Refactor auth',
    '实现用户注册与登录',
    'Migrate DB to Postgres',
    '支付页按钮文案调整并接入新支付渠道',
  ])('routes risky feature %s to full', (title) => {
    expect(classifyRequirementIntent(title).tier).toBe('full');
  });

  it('never explains a lite decision with a keyword that only matched inside another word', () => {
    const result = classifyRequirementIntent('Improve login page copy');
    expect(result.tier).toBe('lite');
    expect(result.reason).not.toMatch(/（log[ ）]/);
  });
});
