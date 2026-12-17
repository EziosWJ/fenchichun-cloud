const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'web-build/**', '.expo/*', 'src/generated/branding/*'],
  },
  // 1. Design System 层禁止反向依赖组件、业务与数据层
  {
    files: ['src/design-system/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/components/*',
                '@/features/*',
                '@/services/*',
                '@/db/*',
                '@/database/*',
                '@/stores/*',
              ],
              message: 'src/design-system 禁止依赖组件、业务、服务、数据库或状态层。',
            },
          ],
        },
      ],
    },
  },
  // 2. Primitive UI 层禁止依赖 Shared、Business、Features、Services、Database 与 Stores
  {
    files: ['src/components/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/components/shared',
                '@/components/shared/*',
                '@/components/feedback',
                '@/components/feedback/*',
                '@/components/navigation',
                '@/components/navigation/*',
                '@/components/business',
                '@/components/business/*',
                '@/features/*',
                '@/services/*',
                '@/db/*',
                '@/database/*',
                '@/stores/*',
              ],
              message:
                'components/ui (Primitive) 不得依赖 Shared、Feedback、Navigation、Business、Features、Services、Database 或 Stores。',
            },
          ],
        },
      ],
    },
  },
  // 3. Shared / Feedback / Navigation UI 层禁止依赖 Business、Features、Services 与 Database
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
              group: [
                '@/components/business',
                '@/components/business/*',
                '@/features/*',
                '@/services/*',
                '@/db/*',
                '@/database/*',
              ],
              message:
                'Shared/Feedback/Navigation UI 组件不得包含业务流程或直接依赖 Business、Features、Services、Database。',
            },
          ],
        },
      ],
    },
  },
  // 4. 业务页面与组件禁止硬编码十六进制颜色（src/design-system 除外）
  {
    files: ['app/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]',
          message: '禁止在页面或组件中硬编码十六进制颜色，请使用语义 Design Tokens 或 useThemeColors()。',
        },
      ],
    },
  },
]);
