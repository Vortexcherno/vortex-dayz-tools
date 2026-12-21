import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Tool registry. To add a tool, create a page component and add one entry here;
 * navigation, routing and the dashboard tool list pick it up automatically.
 * Only list modules that actually work — unfinished modules stay out of the list.
 */
export interface ToolModule {
  path: string;
  label: string;
  icon: string;
  description: string;
  component: LazyExoticComponent<ComponentType>;
  section: 'main' | 'config' | 'help';
}

export const MODULES: ToolModule[] = [
  { path: '/', label: 'Dashboard', icon: 'dashboard', section: 'main', description: 'Overview of your workspace', component: lazy(() => import('./pages/Dashboard')) },
  { path: '/pbo', label: 'PBO Analyzer', icon: 'archive', section: 'main', description: 'Read PBO archives and extract config classes', component: lazy(() => import('./pages/PboAnalyzer')) },
  { path: '/classnames', label: 'Class Names', icon: 'list', section: 'main', description: 'Filter, categorize and export extracted classnames', component: lazy(() => import('./pages/ClassNames')) },
  { path: '/generator', label: 'Types Generator', icon: 'wand', section: 'main', description: 'Generate types.xml entries from classnames', component: lazy(() => import('./pages/Generator')) },
  { path: '/adjust', label: 'Adjust Types Files', icon: 'sliders', section: 'main', description: 'Import, bulk edit, merge and export types.xml', component: lazy(() => import('./pages/Adjust')) },
  { path: '/validator', label: 'XML Validator', icon: 'check', section: 'main', description: 'Check types.xml for errors and bad references', component: lazy(() => import('./pages/Validator')) },
  { path: '/maps', label: 'Map Profiles', icon: 'map', section: 'config', description: 'Economy definitions per map', component: lazy(() => import('./pages/MapProfiles')) },
  { path: '/updates', label: 'Update Manager', icon: 'redo', section: 'config', description: 'Map versions, daily updates, history and rollback', component: lazy(() => import('./pages/Updates')) },
  { path: '/presets', label: 'Configuration Presets', icon: 'layers', section: 'config', description: 'Reusable economy presets', component: lazy(() => import('./pages/Presets')) },
  { path: '/settings', label: 'Settings', icon: 'settings', section: 'config', description: 'Theme, limits and local data', component: lazy(() => import('./pages/Settings')) },
  { path: '/docs', label: 'Documentation', icon: 'book', section: 'help', description: 'How each tool works, field reference and limitations', component: lazy(() => import('./pages/Docs')) },
];
