/**
 * 汾池春移动端 ESLint 架构边界与 Design Token 守护规则示例
 * 实际接入时可按项目 ESLint (flat config / legacy config) 语法调整。
 */

module.exports = {
  overrides: [
    // 1. Primitive UI 层禁止依赖业务与服务层
    {
      files: ['src/components/ui/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '@/components/shared/*',
                  '@/components/business/*',
                  '@/features/*',
                  '@/services/*',
                  '@/database/*',
                ],
                message: 'components/ui (Primitive) 不得依赖 Shared、Business、Features 或数据层。',
              },
            ],
          },
        ],
      },
    },

    // 2. Shared UI 层禁止依赖业务与数据层
    {
      files: [
        'src/components/shared/**/*.{ts,tsx}',
        'src/components/feedback/**/*.{ts,tsx}',
        'src/components/navigation/**/*.{ts,tsx}',
      ],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['@/components/business/*', '@/features/*', '@/services/*', '@/database/*'],
                message: 'Shared UI 组件不得包含业务流程或直接依赖 Features/Services/Database。',
              },
            ],
          },
        ],
      },
    },

    // 3. 业务页面与组件禁止硬编码十六进制颜色（主题与 Token 定义目录除外）
    {
      files: ['src/app/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
      excludedFiles: ['src/design-system/**/*'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: 'Literal[value=/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]',
            message: '禁止在页面或组件中硬编码十六进制颜色，请使用语义 Design Tokens。',
          },
        ],
      },
    },
  ],
};
