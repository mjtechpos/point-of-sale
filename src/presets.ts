/**
 * Business types offered at sign-up. A type only PRE-FILLS the product categories, the base unit and some pack-name
 * suggestions; the owner can change all of it afterwards (Business details > Catalog).
 */
export interface CatalogConfig {
  categories: string[];   // product groups shown in the stock list, filters and the add-item form
  baseUnit: string;       // default base unit for a NEW product (stock is counted in it)
  packNames: string[];    // suggestions in the pack editor
  features: Record<string, boolean>; // which optional screens this business uses (see FEATURES)
  vatOn?: boolean;          // VAT-registered: prices include VAT and receipts show how much
  zraBranchId?: string;
  zraDeviceSerial?: string;
}

/** Optional screens. Terminal, Sales, Stock, End of Day and Analytics are always on. */
export const FEATURES: { id: string; label: string; hint: string }[] = [
  { id: 'tabs',     label: 'Open tabs & customer credit', hint: 'Run a tab, sell on credit, record repayments' },
  { id: 'expenses', label: 'Expenses',                    hint: 'Record money spent from the till or elsewhere' },
  { id: 'drawer',   label: 'Staff cash drawers',          hint: 'Each staff member counts their own cash before selling' },
  { id: 'calendar', label: 'Calendar',                    hint: 'Browse past shifts day by day' },
];
const ALL_ON = { tabs: true, expenses: true, drawer: true, calendar: true };

export interface BusinessType { id: string; label: string; config: CatalogConfig }

export const BUSINESS_TYPES: BusinessType[] = [
  { id: 'bar',        label: 'Bar / liquor store', config: { categories: ['Beer', 'Spirits', 'Wine', 'Soft Drinks', 'Other'], baseUnit: 'bottle', packNames: ['Half crate', 'Crate', 'Box'], features: { ...ALL_ON } } },
  { id: 'shop',       label: 'Grocery / general shop',       config: { categories: ['Groceries', 'Drinks', 'Household', 'Electronics', 'Other'], baseUnit: 'piece', packNames: ['Pack', 'Carton', 'Box'], features: { ...ALL_ON } } },
  { id: 'komboni',    label: 'Mini wholesale shop',              config: { categories: ['Drinks', 'Groceries', 'Cooking oil & flour', 'Household', 'Other'], baseUnit: 'piece', packNames: ['Carton', 'Box', 'Bale'], features: { tabs: true, expenses: true, drawer: false, calendar: false } } },
  { id: 'wholesale',  label: 'Wholesale (any goods)',                 config: { categories: ['Food', 'Household', 'Hardware', 'Other'], baseUnit: 'piece', packNames: ['Pack', 'Carton', 'Bale'], features: { ...ALL_ON } } },
  { id: 'pharmacy',   label: 'Pharmacy',                config: { categories: ['Tablets & capsules', 'Syrups', 'Creams', 'Supplies', 'Other'], baseUnit: 'tablet', packNames: ['Strip', 'Box'], features: { ...ALL_ON, tabs: false } } },
  { id: 'fabric',     label: 'Tailor / fabric shop',        config: { categories: ['Fabric', 'Thread', 'Accessories', 'Other'], baseUnit: 'metre', packNames: ['Roll', 'Bolt'], features: { ...ALL_ON, tabs: false } } },
  { id: 'salon',      label: 'Salon / barbershop',           config: { categories: ['Hair products', 'Skin care', 'Treatments', 'Accessories', 'Other'], baseUnit: 'item', packNames: ['Set', 'Box'], features: { ...ALL_ON, tabs: false } } },
  { id: 'restaurant', label: 'Restaurant / takeaway',          config: { categories: ['Meals', 'Drinks', 'Sides', 'Desserts', 'Other'], baseUnit: 'portion', packNames: ['Large', 'Family'], features: { ...ALL_ON } } },
  { id: 'other',      label: 'Other',                        config: { categories: ['Products', 'Other'], baseUnit: 'piece', packNames: ['Pack', 'Box'], features: { ...ALL_ON } } },
];

export const configForType = (type: string | undefined | null): CatalogConfig => {
  const t = BUSINESS_TYPES.find(b => b.id === type) || BUSINESS_TYPES[BUSINESS_TYPES.length - 1];
  return { categories: [...t.config.categories], baseUnit: t.config.baseUnit, packNames: [...t.config.packNames], features: { ...t.config.features } };
};

/** Saved configs from older versions lack fields, so always merge with the defaults. */
export const withConfigDefaults = (c: Partial<CatalogConfig> | null | undefined, type?: string): CatalogConfig => {
  const d = configForType(type);
  const cats = Array.isArray(c?.categories) ? c!.categories!.map(s => String(s).trim()).filter(Boolean) : [];
  return { categories: cats.length ? cats : d.categories, baseUnit: (c?.baseUnit || d.baseUnit).trim() || d.baseUnit, packNames: Array.isArray(c?.packNames) && c!.packNames!.length ? c!.packNames! : d.packNames, features: { ...d.features, ...(c?.features || {}) },
    // only present once the owner has used them, so existing shops' settings are unchanged
    ...(c?.vatOn !== undefined ? { vatOn: !!c.vatOn, zraBranchId: c.zraBranchId || '', zraDeviceSerial: c.zraDeviceSerial || '' } : {}) };
};
