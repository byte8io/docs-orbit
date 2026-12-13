import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  docsSidebar: [
    'intro',
    {
      type: 'category',
      label: 'Getting started',
      collapsed: false,
      items: [
        'getting-started/quick-start',
        'getting-started/installation',
        'getting-started/first-deployment',
      ],
    },
    {
      type: 'category',
      label: 'The agent',
      items: [
        'agent/install',
        'agent/init',
        'agent/systemd',
        'agent/self-upgrade',
        'agent/logs',
        'agent/multiple-environments',
        'agent/watchdog',
        {
          type: 'category',
          label: 'Managed hosts',
          items: [
            'agent/managed-hosts/overview',
            'agent/managed-hosts/maxcluster',
            'agent/managed-hosts/hypernode',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: 'Environments',
      items: [
        'environments/overview',
        'environments/build-settings',
        'environments/hooks',
        'environments/shared-dirs',
        'environments/agent-tokens',
        'environments/health-checks',
      ],
    },
    {
      type: 'category',
      label: 'Deployments',
      items: [
        'deployments/deploy-types',
        'deployments/triggering',
        'deployments/build-in-ci',
        'deployments/rollback',
        'deployments/notifications',
      ],
    },
    {
      type: 'category',
      label: 'Teams',
      items: [
        'teams/overview',
        'teams/roles',
        'teams/identified-deploys',
      ],
    },
    {
      type: 'category',
      label: 'Zero-downtime',
      items: [
        'zero-downtime/overview',
        'zero-downtime/maintenance-window',
        'zero-downtime/traffic-hold',
        'zero-downtime/waiting-page',
        'zero-downtime/php-and-the-current-symlink',
        'zero-downtime/migration-intelligence',
        'zero-downtime/safe-schema-split',
        'zero-downtime/native-status-checks',
        'zero-downtime/release-safety',
        'zero-downtime/allowlist-ips',
        'zero-downtime/drift-detection',
        'zero-downtime/config-import',
      ],
    },
    {
      type: 'category',
      label: 'API',
      items: [
        'api/graphql',
        'api/personal-access-tokens',
      ],
    },
    'troubleshooting',
  ],
};

export default sidebars;
