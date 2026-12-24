import { PluginSettings, DEFAULT_SETTINGS } from './types/plugin-settings';
import { ColorCoderSettingTab } from './components/SettingsTab';

// Export the types that main.ts expects
export type ColorCoderSettings = PluginSettings;
export { ColorCoderSettingTab, DEFAULT_SETTINGS };
