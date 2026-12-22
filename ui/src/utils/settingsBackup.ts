export type PluginSettings = Record<string, unknown>
export type SettingsScope = 'full' | 'theme'
const format = 'simnook-settings-backup'
const version = 1

// 按设置 Schema 双重筛选组名、字段名，避免将其他组或混入的号卡数据带入主题包。
const themeFields = {
 general: ['sitename', 'defaultLanguage', 'defaultTheme', 'defaultCardStyle', 'defaultSort', 'earthViewMode', 'cancelledLast', 'disablePageAnimation', 'hideAdminEntryWhenLoggedOut', 'visitorInfoCardEnabled'],
 announcement: ['alertEnabled', 'alertTitle', 'alertContent'],
 background: ['backgroundEnabled', 'backgroundType', 'lightBackgroundUrl', 'darkBackgroundUrl', 'backgroundBlur', 'backgroundOverlay'],
}

function isObject(value: unknown): value is PluginSettings {
 return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function themeSettings(settings: PluginSettings, strict = false): PluginSettings {
 const groups: PluginSettings = {}
 for (const [name, fields] of Object.entries(themeFields)) {
  const group = settings[name]
  if (group === undefined) continue
  if (!isObject(group)) throw new TypeError('Invalid theme group')
  groups[name] = Object.fromEntries(Object.entries(group).filter(([field, value]) => {
   if (!fields.includes(field)) {
    if (strict) throw new TypeError('Unknown theme field')
    return false
   }
   if (value !== null && !['string', 'boolean', 'number'].includes(typeof value)) throw new TypeError('Invalid theme field')
   return true
  }))
 }
 return groups
}

// 业务 JSON 原样嵌入，避免经 JavaScript Number 转换损失金额精度。
export function settingsBundle(settings: PluginSettings, business?: string) {
 const header = { format, version, exportedAt: new Date().toISOString() }
 return business
  ? { ...header, scope: 'full', settings, business }
  : { ...header, scope: 'theme', settings: themeSettings(settings) }
}

export type ImportPlan =
 | { scope: 'cards'; content: string }
 | { scope: 'full'; content: string; settings: PluginSettings }
 | { scope: 'theme'; settings: PluginSettings }

export function readBackup(text: string): ImportPlan {
 const data: unknown = JSON.parse(text)
 if (!isObject(data)) throw new TypeError('Invalid backup')
 // 旧格式保持原文，预览和写入都交给原有业务接口校验。
 if (data.format === 'simnook-backup') return { scope: 'cards', content: text }
 if (data.format !== format || data.version !== version || !isObject(data.settings)) throw new TypeError('Invalid settings backup')
 const settings = data.settings
 if (data.scope === 'theme') {
  const keys = ['format', 'version', 'scope', 'exportedAt', 'settings']
  if (Object.keys(data).some(name => !keys.includes(name)) || Object.keys(settings).some(name => !Object.hasOwn(themeFields, name))) throw new TypeError('Unexpected theme data')
  return { scope: 'theme', settings: themeSettings(settings, true) }
 }
 if (data.scope !== 'full' || typeof data.business !== 'string' || !data.business.trim()) throw new TypeError('Invalid business backup')
 return { scope: 'full', settings, content: data.business }
}
