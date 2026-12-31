/**
 * MerchPad Global Context
 * Manages: active session, tally state, sync status, products, shows
 */

import React, { createContext, useContext, useEffect, useReducer, useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
  getDB, getDeviceId, getSetting, setSetting, enqueueSync, addAuditEntry,
  migrateStockTiers, moveStock, saveProductDetails, deleteProductEverywhere, setSaleVoided,
  Product, ProductVariant, Show, SaleSession, TallyBatch, StockAdjustment, AuditEntry,
  calcStockStatus, StockStatus, TeamMember, normalizeProduct,
} from '../lib/db';
import { startSyncWorker } from '../lib/syncWorker';
import { pullProject, restoreProjectFromServer } from '../lib/restoreFromServer';
import { toast } from 'sonner';
import { toCents } from '../lib/utils';
import { useProjects } from './ProjectContext';
import { t } from '../lib/lang';

// ── Tally State ────────────────────────────────────────────────────────────

export interface TallyItem {
  variantId: string;
  variantName: string;
  qty: number;
  unitPrice: number;
}

export interface TallyState {
  items: Record<string, TallyItem>; // variantId → TallyItem
  /** The basket before each tap, oldest first, so that Undo can walk back through all of them. */
  history: Array<TallyState['items']>;
}

// ── App State ──────────────────────────────────────────────────────────────

export type SyncStatus = 'online' | 'offline' | 'syncing';

export interface AppState {
  deviceId: string;
  repName: string;
  products: Product[];
  shows: Show[];
  teamMembers: TeamMember[];
  activeSession: SaleSession | null;
  tally: TallyState;
  syncStatus: SyncStatus;
  isLoading: boolean;
  settings: {
    undoEnabled: boolean;
    stockThresholdYellow: number;
    stockThresholdRed: number;
    requireMoneyInput: boolean;
    allowMidSaleRestock: boolean;
    stickyBarTally: boolean;
    stickyBarRegister: boolean;
    requireDiscountReason: boolean;
    allowSellerDebt: boolean;
    requireDebtReason: boolean;
    currency: string;
    defaultStockLocation: 'road' | 'warehouse';
    requireTransferNote: boolean;
    registerResetBigNumbers: boolean;
    /** A warehouse (stock kept away from the road) exists only once the user creates one. */
    warehouseEnabled: boolean;
    /** What the user calls it: Warehouse, Van, Shop… */
    warehouseName: string;
  };
}

// ── Actions ────────────────────────────────────────────────────────────────

type Action =
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_PRODUCTS'; payload: Product[] }
  | { type: 'SET_SHOWS'; payload: Show[] }
  | { type: 'SET_REP_NAME'; payload: string }
  | { type: 'SET_ACTIVE_SESSION'; payload: SaleSession | null }
  | { type: 'TALLY_INCREMENT'; payload: { variantId: string; variantName: string; unitPrice: number } }
  | { type: 'TALLY_DECREMENT'; payload: { variantId: string; variantName: string } }
  | { type: 'TALLY_UNDO_LAST' }
  | { type: 'TALLY_REMOVE_VARIANT'; payload: { variantId: string } }
  | { type: 'TALLY_CLEAR' }
  | { type: 'SET_SYNC_STATUS'; payload: SyncStatus }
  | { type: 'SET_SETTINGS'; payload: Partial<AppState['settings']> }
  | { type: 'UPDATE_PRODUCT'; payload: Product }
  | { type: 'DELETE_PRODUCT'; payload: string }
  | { type: 'MERGE_PRODUCTS'; payload: Product[] }
  | { type: 'ADD_SHOW'; payload: Show }
  | { type: 'UPDATE_SHOW'; payload: Show }
  | { type: 'SET_TEAM_MEMBERS'; payload: TeamMember[] }
  | { type: 'UPSERT_TEAM_MEMBER'; payload: TeamMember }
  | { type: 'DELETE_TEAM_MEMBER'; payload: string }
  | { type: 'DELETE_SHOW'; payload: string };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_LOADING':
      return { ...state, isLoading: action.payload };

    case 'SET_PRODUCTS':
      return { ...state, products: action.payload.map(normalizeProduct) };

    case 'SET_SHOWS':
      return { ...state, shows: action.payload };

    case 'SET_REP_NAME':
      return { ...state, repName: action.payload };

    case 'SET_ACTIVE_SESSION':
      return { ...state, activeSession: action.payload, tally: { items: {}, history: [] } };

    case 'TALLY_INCREMENT': {
      const { variantId, variantName, unitPrice } = action.payload;
      const existing = state.tally.items[variantId];
      return {
        ...state,
        tally: {
          items: {
            ...state.tally.items,
            [variantId]: {
              variantId,
              variantName,
              qty: (existing?.qty ?? 0) + 1,
              unitPrice,
            },
          },
          history: [...state.tally.history, state.tally.items],
        },
      };
    }

    case 'TALLY_DECREMENT': {
      const { variantId } = action.payload;
      const existing = state.tally.items[variantId];
      if (!existing || existing.qty <= 0) return state;
      const newQty = existing.qty - 1;
      const newItems = { ...state.tally.items };
      if (newQty <= 0) {
        delete newItems[variantId];
      } else {
        newItems[variantId] = { ...existing, qty: newQty };
      }
      return {
        ...state,
        tally: {
          items: newItems,
          history: [...state.tally.history, state.tally.items],
        },
      };
    }

    case 'TALLY_UNDO_LAST': {
      const before = state.tally.history[state.tally.history.length - 1];
      if (!before) return state;
      return { ...state, tally: { items: before, history: state.tally.history.slice(0, -1) } };
    }

    case 'TALLY_CLEAR':
      return { ...state, tally: { items: {}, history: [] } };
    case 'TALLY_REMOVE_VARIANT': {
      const newItems = { ...state.tally.items };
      delete newItems[action.payload.variantId];
      return { ...state, tally: { ...state.tally, items: newItems } };
    }

    case 'SET_SYNC_STATUS':
      return { ...state, syncStatus: action.payload };

    case 'SET_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.payload } };

    case 'UPDATE_PRODUCT':
      return {
        ...state,
        products: state.products.map(p => p.id === action.payload.id ? normalizeProduct(action.payload) : p),
      };

    case 'DELETE_PRODUCT':
      return { ...state, products: state.products.filter(p => p.id !== action.payload) };

    case 'MERGE_PRODUCTS': {
      const incoming = new Map(action.payload.map(p => [p.id, normalizeProduct(p)]));
      const known = new Set(state.products.map(p => p.id));
      return {
        ...state,
        products: [
          ...state.products.map(p => incoming.get(p.id) ?? p),
          ...Array.from(incoming.values()).filter(p => !known.has(p.id)),
        ],
      };
    }

    case 'ADD_SHOW':
      return { ...state, shows: [...state.shows, action.payload] };

    case 'UPDATE_SHOW':
      return {
        ...state,
        shows: state.shows.map(s => s.id === action.payload.id ? action.payload : s),
      };

    case 'DELETE_SHOW':
      return { ...state, shows: state.shows.filter(s => s.id !== action.payload) };

    case 'SET_TEAM_MEMBERS':
      return { ...state, teamMembers: action.payload };

    case 'UPSERT_TEAM_MEMBER': {
      const exists = state.teamMembers.some(m => m.id === action.payload.id);
      return {
        ...state,
        teamMembers: exists
          ? state.teamMembers.map(m => m.id === action.payload.id ? action.payload : m)
          : [...state.teamMembers, action.payload],
      };
    }

    case 'DELETE_TEAM_MEMBER':
      return { ...state, teamMembers: state.teamMembers.filter(m => m.id !== action.payload) };

    default:
      return state;
  }
}

// ── Context ────────────────────────────────────────────────────────────────

interface MerchPadContextValue {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  // High-level actions
  startSession: (showId: string, repName: string, standName?: string) => Promise<SaleSession>;
  endSession: () => Promise<void>;
  confirmSale: (opts?: {
    shortfallType?: 'discount' | 'seller_debt';
    shortfallAmount?: number;
    shortfallReason?: string;
    shortfallMemberId?: string;
    tallyOverride?: TallyState;
  }) => Promise<TallyBatch | null>;
  recordSellerDebt: (memberId: string, amount: number) => Promise<void>;
  voidLastSale: () => Promise<TallyBatch | null>;
  /** Void a specific sale of the active session (no-op if already voided) */
  voidSale: (batchId: string) => Promise<TallyBatch | null>;
  restoreVoidedSale: (batchId: string) => Promise<TallyBatch | null>;
  adjustStock: (variantId: string, productId: string, variantName: string, delta: number, reason: StockAdjustment['reason'], notes?: string, adjusterName?: string, stockLocation?: 'road' | 'warehouse') => Promise<void>;
  /** `openedAs`: the product as it was when the user started editing its counts */
  saveProduct: (product: Product, openedAs?: Product) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  saveShow: (show: Show) => Promise<void>;
  deleteShow: (showId: string) => Promise<void>;
  getVariantStockStatus: (variant: ProductVariant) => StockStatus;
  getSessionSoldQty: (variantId: string) => number;
  getTallyTotal: () => { units: number; revenue: number };
  getAuditLog: (sessionId?: string) => Promise<AuditEntry[]>;
  transferStock: (variantId: string, productId: string, variantName: string, direction: 'to_road' | 'to_warehouse', qty: number, note?: string) => Promise<void>;
  startOneOffSession: (repName: string) => Promise<SaleSession>;
  saveTeamMember: (member: TeamMember) => Promise<void>;
  deleteTeamMember: (memberId: string) => Promise<void>;
  getTeamMemberStats: (memberId: string) => Promise<{ shifts: number; hoursWorked: number; totalItems: number; totalRevenue: number }>;
}

const MerchPadContext = createContext<MerchPadContextValue | null>(null);

export function useMerchPad(): MerchPadContextValue {
  const ctx = useContext(MerchPadContext);
  if (!ctx) throw new Error('useMerchPad must be used within MerchPadProvider');
  return ctx;
}

// ── Provider ───────────────────────────────────────────────────────────────

const initialState: AppState = {
  deviceId: getDeviceId(),
  repName: '',
  products: [],
  shows: [],
  teamMembers: [],
  activeSession: null,
  tally: { items: {}, history: [] },
  syncStatus: navigator.onLine ? 'online' : 'offline',
  isLoading: true,
  settings: {
    undoEnabled: true,
    stockThresholdYellow: 0.3,
    stockThresholdRed: 0.1,
    requireMoneyInput: false,
    allowMidSaleRestock: false,
    stickyBarTally: true,
    stickyBarRegister: true,
    requireDiscountReason: true,
    allowSellerDebt: true,
    requireDebtReason: true,
    currency: 'EUR',
    defaultStockLocation: 'road',
    requireTransferNote: false,
    registerResetBigNumbers: false,
    warehouseEnabled: false,
    warehouseName: t('Warehouse'),
  },
};

export function MerchPadProvider({ children }: { children: React.ReactNode }) {
  const { activeProject } = useProjects();
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  // ── One-time DB migration (runs once on mount, not per project) ─────────

  useEffect(() => {
    migrateStockTiers().catch(err =>
      console.error('[MerchPad] Stock tier migration failed:', err)
    );
  }, []);

  // ── Boot ────────────────────────────────────────────────────────────────

  const activeProjectId = activeProject?.id;
  useEffect(() => {
    let cancelled = false; // another project was opened while this one was loading
    async function boot() {
      if (!activeProjectId) return;
      dispatch({ type: 'SET_LOADING', payload: true });
      try {
      const db = await getDB();
      const projectId = activeProjectId;

      // Restore from server only when this device has NO local data at all for this
      // project (new device / cleared storage). Checking both products AND shows
      // prevents a false-positive restore after the user intentionally deletes products
      // via DangerZone, which would overwrite local-only shows with stale server data.
      const existingProducts = await db.getAllFromIndex('products', 'by-project', projectId);
      const existingShows = await db.getAllFromIndex('shows', 'by-project', projectId);
      const isEmptyProject = existingProducts.length === 0 && existingShows.length === 0;
      // Emptied here a moment ago: the server may still hold what was deleted, and would bring it back
      const deletionsWaiting = (await db.getAllFromIndex('syncQueue', 'by-project', projectId))
        .some(i => i.type === 'product_delete' || i.type === 'show_delete');
      if (isEmptyProject && !deletionsWaiting && navigator.onLine) {
        await restoreProjectFromServer(projectId);
      }

      const [products, shows, repName, undoEnabled, requireMoneyInput, allowMidSaleRestock, stockThresholdYellow, stockThresholdRed, stickyBarTally, stickyBarRegister, requireDiscountReason, allowSellerDebt, requireDebtReason, currency, defaultStockLocation, requireTransferNote, registerResetBigNumbers, warehouseEnabledSetting, warehouseName] = await Promise.all([
        db.getAllFromIndex('products', 'by-project', projectId),
        db.getAllFromIndex('shows', 'by-project', projectId),
        getSetting<string>(projectId, 'repName', ''),
        getSetting<boolean>(projectId, 'undoEnabled', true),
        getSetting<boolean>(projectId, 'requireMoneyInput', false),
        getSetting<boolean>(projectId, 'allowMidSaleRestock', false),
        getSetting<number>(projectId, 'stockThresholdYellow', 0.3),
        getSetting<number>(projectId, 'stockThresholdRed', 0.1),
        getSetting<boolean>(projectId, 'stickyBarTally', true),
        getSetting<boolean>(projectId, 'stickyBarRegister', true),
        getSetting<boolean>(projectId, 'requireDiscountReason', true),
        getSetting<boolean>(projectId, 'allowSellerDebt', true),
        getSetting<boolean>(projectId, 'requireDebtReason', true),
        getSetting<string>(projectId, 'currency', 'EUR'),
        getSetting<'road' | 'warehouse'>(projectId, 'defaultStockLocation', 'road'),
        getSetting<boolean>(projectId, 'requireTransferNote', false),
        getSetting<boolean>(projectId, 'registerResetBigNumbers', false),
        getSetting<boolean | null>(projectId, 'warehouseEnabled', null),
        getSetting<string>(projectId, 'warehouseName', t('Warehouse')),
      ]);
      // Settings stay on this device, so a warehouse that holds stock always counts as created
      // (e.g. after a restore on a new phone); before the setting existed every account had one.
      const warehouseHasStock = products.some(p => p.variants.some(v => (v.warehouseStock ?? 0) > 0));
      const warehouseEnabled = warehouseEnabledSetting ?? warehouseHasStock;

      const teamMembers = await db.getAllFromIndex('teamMembers', 'by-project', projectId);
      const activeSessions = await db.getAllFromIndex('sessions', 'by-status', 'active');
      if (cancelled) return;
      dispatch({ type: 'SET_PRODUCTS', payload: products });
      dispatch({ type: 'SET_SHOWS', payload: shows });
      dispatch({ type: 'SET_TEAM_MEMBERS', payload: teamMembers });
      dispatch({ type: 'SET_REP_NAME', payload: repName });
      dispatch({ type: 'SET_SETTINGS', payload: {
        undoEnabled, requireMoneyInput, allowMidSaleRestock, stockThresholdYellow, stockThresholdRed,
        stickyBarTally, stickyBarRegister, requireDiscountReason, allowSellerDebt, requireDebtReason,
        currency, requireTransferNote, registerResetBigNumbers,
        defaultStockLocation: warehouseEnabled || warehouseHasStock ? defaultStockLocation : 'road',
        warehouseEnabled: warehouseEnabled || warehouseHasStock, warehouseName,
      } });
      // The project's running session, or none: a session of the project that was open before must
      // not stay. Pick the most recently started one — IndexedDB index order is by uuid (random),
      // so [0] could be an old, never-closed session with stale sales.
      const newest = activeSessions
        .filter(s => s.projectId === projectId)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      dispatch({ type: 'SET_ACTIVE_SESSION', payload: newest ?? null });

      dispatch({ type: 'SET_LOADING', payload: false });
      } catch (err) {
        console.error('[MerchPad] Boot error:', err);
        if (cancelled) return;
        // Still clear loading so the UI renders instead of hanging forever
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    }
    boot();
    return () => { cancelled = true; };
  }, [activeProjectId]);

  // ── Online/Offline detection ─────────────────────────────────────────────

  useEffect(() => {
    const handleOnline = () => dispatch({ type: 'SET_SYNC_STATUS', payload: 'online' });
    const handleOffline = () => dispatch({ type: 'SET_SYNC_STATUS', payload: 'offline' });
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // ── Sync worker: sends the account's changes, whichever project is open, and brings what its
  //    other phones changed in this one ─────────────────────────────────────

  useEffect(() => {
    if (!activeProjectId || state.isLoading) return; // loading would put back what it read before
    let stopped = false;
    const stop = startSyncWorker(async () => {
      const { products, goneShows } = await pullProject(activeProjectId, stateRef.current.activeSession?.showId);
      if (stopped) return;
      if (products.length > 0) dispatch({ type: 'MERGE_PRODUCTS', payload: products });
      for (const show of goneShows) {
        dispatch({ type: 'DELETE_SHOW', payload: show.id });
        toast.info(t('{name} was deleted in Moshly. Its sales are kept.', { name: show.name }));
      }
    });
    return () => { stopped = true; stop(); };
  }, [activeProjectId, state.isLoading]);

  // ── Actions ──────────────────────────────────────────────────────────────

  // Close any sessions still marked active for this project, so only one can be active at a time
  const closeStaleActiveSessions = useCallback(async (projectId: string) => {
    const db = await getDB();
    const active = await db.getAllFromIndex('sessions', 'by-status', 'active');
    const endedAt = new Date().toISOString();
    for (const s of active.filter(s => s.projectId === projectId)) {
      const ended: SaleSession = { ...s, status: 'ended', endedAt };
      await db.put('sessions', ended);
      await enqueueSync(projectId, 'session_end', ended);
    }
  }, []);

  const startSession = useCallback(async (showId: string, repName: string, standName?: string): Promise<SaleSession> => {
    if (!activeProject) throw new Error('No active project');
    const db = await getDB();
    const deviceId = getDeviceId();
    const projectId = activeProject.id;
    await closeStaleActiveSessions(projectId);

    // Build stock snapshot from current product state
    const products = await db.getAllFromIndex('products', 'by-project', projectId);
    const stockSnapshot: Record<string, number> = {};
    for (const p of products) {
      for (const v of p.variants) {
        stockSnapshot[v.id] = v.currentStock;
      }
    }

    const session: SaleSession = {
      id: uuidv4(),
      projectId,
      showId,
      deviceId,
      repName,
      standName,
      startedAt: new Date().toISOString(),
      status: 'active',
      sessionType: 'show',
      stockSnapshot,
    };

    await db.put('sessions', session);
    await setSetting(projectId, 'repName', repName);
    await addAuditEntry(projectId, {
      sessionId: session.id,
      showId,
      deviceId,
      action: 'session_started',
      entityType: 'session',
      entityId: session.id,
      description: `Sale session started by ${repName}${standName ? ` at ${standName}` : ''}`,
      actorName: repName,
      timestamp: session.startedAt,
    });
    await enqueueSync(projectId, 'session_start', session);

    dispatch({ type: 'SET_ACTIVE_SESSION', payload: session });
    dispatch({ type: 'SET_REP_NAME', payload: repName });

    return session;
  }, [activeProject]);

  const endSession = useCallback(async () => {
    const session = stateRef.current.activeSession;
    if (!session || !activeProject) return;

    const db = await getDB();
    const projectId = activeProject.id;
    const updatedSession: SaleSession = { ...session, status: 'ended', endedAt: new Date().toISOString() };
    await db.put('sessions', updatedSession);
    await addAuditEntry(projectId, {
      sessionId: session.id,
      showId: session.showId,
      deviceId: session.deviceId,
      action: 'session_ended',
      entityType: 'session',
      entityId: session.id,
      description: `Sale session ended by ${session.repName}`,
      actorName: session.repName,
      timestamp: updatedSession.endedAt!,
    });
    await enqueueSync(projectId, 'session_end', updatedSession);
    dispatch({ type: 'SET_ACTIVE_SESSION', payload: null });
  }, [activeProject]);

  /** An amount for the activity log, in the project's currency. */
  const money = (amount = 0) => {
    const { currency } = stateRef.current.settings;
    return `${currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€'}${amount.toFixed(2)}`;
  };

  /** Takes sold items out of road stock (-1), or puts them back (1). */
  const moveRoadStock = useCallback(async (items: TallyBatch['items'], sign: 1 | -1) => {
    for (const p of stateRef.current.products) {
      const own = items.filter(i => p.variants.some(v => v.id === i.variantId));
      if (own.length === 0) continue;
      const saved = await moveStock(p.id, () =>
        own.map(i => ({ variantId: i.variantId, place: 'road', delta: sign * i.qty })));
      if (saved) dispatch({ type: 'UPDATE_PRODUCT', payload: saved });
    }
  }, []);

  /** Adds to what a seller owes; a negative amount takes it off again. */
  const recordSellerDebt = useCallback(async (memberId: string, amount: number) => {
    const db = await getDB();
    const member = await db.get('teamMembers', memberId);
    if (!member) return;
    const updated: TeamMember = { ...member, totalDebt: Math.max(0, (member.totalDebt ?? 0) + amount), updatedAt: new Date().toISOString() };
    await db.put('teamMembers', updated);
    await enqueueSync(member.projectId, 'team_member_upsert', updated);
    dispatch({ type: 'UPSERT_TEAM_MEMBER', payload: updated });
  }, []);

  const confirmSale = useCallback(async (opts?: {
    shortfallType?: 'discount' | 'seller_debt';
    shortfallAmount?: number;
    shortfallReason?: string;
    shortfallMemberId?: string;
    tallyOverride?: TallyState;
  }): Promise<TallyBatch | null> => {
    const { tally: stateTally, activeSession, repName, products: stateProducts } = stateRef.current;
    const tally = opts?.tallyOverride || stateTally;
    const items = Object.values(tally.items).filter(i => i.qty > 0);
    if (items.length === 0 || !activeSession) return null;

    const db = await getDB();
    const projectId = activeSession.projectId;
    const now = new Date().toISOString();
    const totalItems = items.reduce((s, i) => s + i.qty, 0);
    const totalPrice = toCents(items.reduce((s, i) => s + i.qty * i.unitPrice, 0));

    const batch: TallyBatch = {
      id: uuidv4(),
      projectId: activeSession.projectId,
      sessionId: activeSession.id,
      showId: activeSession.showId,
      deviceId: activeSession.deviceId,
      repName,
      // unitCost is snapshotted at sale time, so later cost edits don't rewrite past profit
      items: items.map(i => {
        const unitCost = stateProducts.flatMap(p => p.variants).find(v => v.id === i.variantId)?.unitCost;
        return { variantId: i.variantId, variantName: i.variantName, qty: i.qty, unitPrice: i.unitPrice, ...(unitCost !== undefined && { unitCost }) };
      }),
      totalItems,
      totalPrice,
      confirmedAt: now,
      status: 'pending',
      ...(opts?.shortfallType && {
        shortfallType: opts.shortfallType,
        shortfallAmount: opts.shortfallAmount,
        shortfallReason: opts.shortfallReason,
        shortfallMemberId: opts.shortfallMemberId,
      }),
    };

    await db.put('tallyBatches', batch);

    await moveRoadStock(batch.items, -1);

    await addAuditEntry(projectId, {
      sessionId: activeSession.id,
      showId: activeSession.showId,
      deviceId: activeSession.deviceId,
      action: 'tally_confirmed',
      entityType: 'tally_batch',
      entityId: batch.id,
      description: `Sale confirmed: ${totalItems} items · ${money(totalPrice)} by ${repName}`,
      actorName: repName,
      newValue: batch.items,
      timestamp: now,
    });

    // Write shortfall-specific audit entry
    if (opts?.shortfallType === 'discount') {
      await addAuditEntry(projectId, {
        sessionId: activeSession.id,
        showId: activeSession.showId,
        deviceId: activeSession.deviceId,
        action: 'sale_discounted',
        entityType: 'tally_batch',
        entityId: batch.id,
        description: `Discount applied: ${money(opts.shortfallAmount)} shortfall${opts.shortfallReason ? ` — ${opts.shortfallReason}` : ''}`,
        actorName: repName,
        reason: opts.shortfallReason,
        timestamp: now,
      });
    } else if (opts?.shortfallType === 'seller_debt' && opts.shortfallMemberId) {
      const member = stateRef.current.teamMembers.find(m => m.id === opts.shortfallMemberId);
      await addAuditEntry(projectId, {
        sessionId: activeSession.id,
        showId: activeSession.showId,
        deviceId: activeSession.deviceId,
        action: 'seller_debt_recorded',
        entityType: 'team_member',
        entityId: opts.shortfallMemberId,
        description: `Seller debt: ${money(opts.shortfallAmount)} owed by ${member?.name ?? 'Unknown'}${opts.shortfallReason ? ` — ${opts.shortfallReason}` : ''}`,
        actorName: repName,
        reason: opts.shortfallReason,
        timestamp: now,
      });
    }

    await enqueueSync(projectId, 'tally_batch', batch);
    return batch;
  }, []);

  // Void one sale of the active session: mark it voided and put its items back in road stock
  const voidSale = useCallback(async (batchId: string): Promise<TallyBatch | null> => {
    const { activeSession, repName } = stateRef.current;
    if (!activeSession) return null;
    const db = await getDB();
    const last = await db.get('tallyBatches', batchId);
    if (!last || last.sessionId !== activeSession.id) return null;
    const voided = await setSaleVoided(batchId, true);
    if (!voided) return null;

    const projectId = activeSession.projectId;
    await moveRoadStock(last.items, 1);
    if (last.shortfallType === 'seller_debt' && last.shortfallMemberId) {
      await recordSellerDebt(last.shortfallMemberId, -(last.shortfallAmount ?? 0));
    }

    await addAuditEntry(projectId, {
      sessionId: activeSession.id,
      showId: activeSession.showId,
      deviceId: activeSession.deviceId,
      action: 'tally_voided',
      entityType: 'tally_batch',
      entityId: last.id,
      description: `Sale undone: ${last.totalItems} items · ${money(last.totalPrice)} by ${repName}`,
      actorName: repName,
      oldValue: last.items,
      timestamp: new Date().toISOString(),
    });
    await enqueueSync(projectId, 'tally_batch', voided);
    return voided;
  }, []);

  // Undo the most recent non-voided sale of the active session
  const voidLastSale = useCallback(async (): Promise<TallyBatch | null> => {
    const { activeSession } = stateRef.current;
    if (!activeSession) return null;
    const db = await getDB();
    const batches = await db.getAllFromIndex('tallyBatches', 'by-session', activeSession.id);
    const last = batches
      .filter(b => b.status !== 'voided')
      .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))[0];
    return last ? voidSale(last.id) : null;
  }, [voidSale]);

  // Redo: bring a voided sale back (status pending again) and take its items out of road stock again
  const restoreVoidedSale = useCallback(async (batchId: string): Promise<TallyBatch | null> => {
    const { activeSession, repName } = stateRef.current;
    const batch = await setSaleVoided(batchId, false);
    if (!batch) return null;

    await moveRoadStock(batch.items, -1);
    if (batch.shortfallType === 'seller_debt' && batch.shortfallMemberId) {
      await recordSellerDebt(batch.shortfallMemberId, batch.shortfallAmount ?? 0);
    }

    await addAuditEntry(batch.projectId, {
      sessionId: batch.sessionId,
      showId: batch.showId,
      deviceId: batch.deviceId,
      action: 'tally_confirmed',
      entityType: 'tally_batch',
      entityId: batch.id,
      description: `Sale restored (redo): ${batch.totalItems} items · ${money(batch.totalPrice)}`,
      actorName: repName || activeSession?.repName || 'Unknown',
      newValue: batch.items,
      timestamp: new Date().toISOString(),
    });
    await enqueueSync(batch.projectId, 'tally_batch', batch);
    return batch;
  }, []);

  const adjustStock = useCallback(async (
    variantId: string,
    productId: string,
    variantName: string,
    delta: number,
    reason: StockAdjustment['reason'],
    notes?: string,
    adjusterName?: string,
    stockLocation: 'road' | 'warehouse' = 'road'
  ) => {
    if (!activeProject) return;
    const db = await getDB();
    const projectId = activeProject.id;
    const { activeSession, repName } = stateRef.current;
    const now = new Date().toISOString();
    const resolvedAdjusterName = adjusterName?.trim() || repName || 'Unknown';

    const adjustment: StockAdjustment = {
      id: uuidv4(),
      projectId,
      variantId,
      variantName,
      sessionId: activeSession?.id ?? 'no-session',
      showId: activeSession?.showId ?? 'no-show',
      delta,
      reason,
      notes,
      adjustedBy: resolvedAdjusterName,
      adjustedAt: now,
    };

    await db.put('stockAdjustments', adjustment);
    await enqueueSync(projectId, 'stock_adjustment', adjustment);

    const saved = await moveStock(productId, () => [{ variantId, place: stockLocation, delta }]);
    if (saved) dispatch({ type: 'UPDATE_PRODUCT', payload: saved });

    await addAuditEntry(projectId, {
      sessionId: activeSession?.id ?? 'no-session',
      showId: activeSession?.showId ?? 'no-show',
      deviceId: getDeviceId(),
      action: 'stock_adjusted',
      entityType: 'product_variant',
      entityId: variantId,
      description: `Stock adjusted (${stockLocation}): ${variantName} ${delta > 0 ? '+' : ''}${delta} (${reason})${notes ? ` — ${notes}` : ''}`,
      actorName: resolvedAdjusterName,
      reason,
      timestamp: now,
    });
  }, [activeProject]);

  const saveProduct = useCallback(async (product: Product, openedAs?: Product) => {
    if (!activeProject) return;
    const saved = await saveProductDetails({ ...product, projectId: activeProject.id }, openedAs);
    dispatch({ type: 'MERGE_PRODUCTS', payload: [saved] });
  }, [activeProject]);

  const deleteProduct = useCallback(async (productId: string) => {
    if (!activeProject) return;
    await deleteProductEverywhere({ id: productId, projectId: activeProject.id });
    dispatch({ type: 'DELETE_PRODUCT', payload: productId });
  }, [activeProject]);

  const deleteShow = useCallback(async (showId: string) => {
    if (!activeProject) return;
    const db = await getDB();
    await db.delete('shows', showId);
    await enqueueSync(activeProject.id, 'show_delete', { id: showId });
    dispatch({ type: 'DELETE_SHOW', payload: showId });
  }, [activeProject]);

  const saveTeamMember = useCallback(async (member: TeamMember) => {
    if (!activeProject) return;
    const db = await getDB();
    const taggedMember = { ...member, projectId: activeProject.id };
    await db.put('teamMembers', taggedMember);
    await enqueueSync(activeProject.id, 'team_member_upsert', taggedMember);
    dispatch({ type: 'UPSERT_TEAM_MEMBER', payload: taggedMember });
  }, [activeProject]);

  const deleteTeamMember = useCallback(async (memberId: string) => {
    if (!activeProject) return;
    const db = await getDB();
    await db.delete('teamMembers', memberId);
    await enqueueSync(activeProject.id, 'team_member_delete', { id: memberId });
    dispatch({ type: 'DELETE_TEAM_MEMBER', payload: memberId });
  }, [activeProject]);

  const getTeamMemberStats = useCallback(async (memberId: string) => {
    if (!activeProject) return { shifts: 0, hoursWorked: 0, totalItems: 0, totalRevenue: 0 };
    const db = await getDB();
    const projectId = activeProject.id;
    const member = stateRef.current.teamMembers.find(m => m.id === memberId);
    if (!member) return { shifts: 0, hoursWorked: 0, totalItems: 0, totalRevenue: 0 };
    // Sessions where repName matches member name
    const allSessions = await db.getAllFromIndex('sessions', 'by-project', projectId);
    const memberSessions = allSessions.filter(s => s.repName === member.name);
    const shifts = memberSessions.length;
    const hoursWorked = memberSessions.reduce((sum, s) => {
      if (!s.endedAt) return sum;
      const ms = new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime();
      return sum + ms / 3_600_000;
    }, 0);
    // Tally batches for those sessions
    let totalItems = 0;
    let totalRevenue = 0;
    for (const s of memberSessions) {
      const batches = await db.getAllFromIndex('tallyBatches', 'by-session', s.id);
      for (const b of batches) {
        if (b.status !== 'voided') {
          totalItems += b.totalItems;
          totalRevenue += b.totalPrice;
        }
      }
    }
    return { shifts, hoursWorked, totalItems, totalRevenue };
  }, [activeProject]);

  const saveShow = useCallback(async (show: Show) => {
    if (!activeProject) return;
    const db = await getDB();
    const taggedShow = { ...show, projectId: activeProject.id };
    await db.put('shows', taggedShow);
    await enqueueSync(activeProject.id, 'show_upsert', taggedShow);
    const existing = stateRef.current.shows.find(s => s.id === taggedShow.id);
    if (existing) {
      dispatch({ type: 'UPDATE_SHOW', payload: taggedShow });
    } else {
      dispatch({ type: 'ADD_SHOW', payload: taggedShow });
    }
  }, [activeProject]);

  // NOTE: intentionally NOT wrapped in useCallback with empty deps — must close over
  // reactive `state` so Tally cards re-render with fresh stock after each confirmed sale.
  const getVariantStockStatus = (variant: ProductVariant): StockStatus => {
    const { activeSession, settings, products } = state;
    // Use the live currentStock from the products array (kept up to date by every stock change)
    const liveVariant = products.flatMap(p => p.variants).find(v => v.id === variant.id) ?? variant;
    const initial = activeSession?.stockSnapshot[variant.id] ?? liveVariant.initialStock;
    const current = liveVariant.roadStock ?? liveVariant.currentStock;
    if (current <= 0) return 'empty';
    const pct = current / (initial || 1);
    if (pct > settings.stockThresholdYellow) return 'high';
    if (pct > settings.stockThresholdRed) return 'medium';
    return 'low';
  };

  const getSessionSoldQty = useCallback((variantId: string): number => {
    return stateRef.current.tally.items[variantId]?.qty ?? 0;
  }, []);

  const getTallyTotal = useCallback(() => {
    const items = Object.values(stateRef.current.tally.items);
    return {
      units: items.reduce((s, i) => s + i.qty, 0),
      revenue: toCents(items.reduce((s, i) => s + i.qty * i.unitPrice, 0)),
    };
  }, []);

  const getAuditLog = useCallback(async (sessionId?: string): Promise<AuditEntry[]> => {
    if (!activeProject) return [];
    const db = await getDB();
    const projectId = activeProject.id;
    if (sessionId) {
      return db.getAllFromIndex('auditLog', 'by-session', sessionId);
    }
    const all = await db.getAllFromIndex('auditLog', 'by-project', projectId);
    return all.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [activeProject]);

  const transferStock = useCallback(async (
    variantId: string,
    productId: string,
    variantName: string,
    direction: 'to_road' | 'to_warehouse',
    qty: number,
    note?: string
  ) => {
    if (!activeProject) return;
    const projectId = activeProject.id;
    const { repName } = stateRef.current;
    const now = new Date().toISOString();

    // Counts before and after, read inside the transaction: several moves in a row (Stock page),
    // or a sale in the middle of one, must each see the previous one
    let warehouseStock = 0, roadStock = 0, newWarehouse = 0, newRoad = 0;
    const updatedProduct = await moveStock(productId, product => {
      const v = product.variants.find(v => v.id === variantId);
      if (!v) return [];
      warehouseStock = v.warehouseStock ?? 0;
      roadStock = v.roadStock ?? v.currentStock;
      const toRoad = direction === 'to_road' ? Math.min(qty, warehouseStock) : -Math.min(qty, roadStock);
      newWarehouse = warehouseStock - toRoad;
      newRoad = roadStock + toRoad;
      return [{ variantId, place: 'road', delta: toRoad }, { variantId, place: 'warehouse', delta: -toRoad }];
    });
    if (!updatedProduct) return;

    dispatch({ type: 'UPDATE_PRODUCT', payload: updatedProduct });

    await addAuditEntry(projectId, {
      sessionId: stateRef.current.activeSession?.id ?? 'no-session',
      showId: stateRef.current.activeSession?.showId ?? 'no-show',
      deviceId: getDeviceId(),
      action: 'stock_transferred',
      entityType: 'product_variant',
      entityId: variantId,
      description: `Stock transfer: ${variantName} — ${direction === 'to_road' ? `WH→Road +${qty}` : `Road→WH +${qty}`}${note ? ` | Note: ${note}` : ''}`,
      actorName: repName || 'Unknown',
      oldValue: { warehouseStock, roadStock },
      newValue: { warehouseStock: newWarehouse, roadStock: newRoad },
      reason: note,
      timestamp: now,
    });
  }, [activeProject]);

  const startOneOffSession = useCallback(async (repName: string): Promise<SaleSession> => {
    if (!activeProject) throw new Error('No active project');
    const db = await getDB();
    const deviceId = getDeviceId();
    const projectId = activeProject.id;
    await closeStaleActiveSessions(projectId);
    const products = stateRef.current.products;
    const stockSnapshot: Record<string, number> = {};
    for (const p of products) {
      for (const v of p.variants) { stockSnapshot[v.id] = v.currentStock; }
    }
    const session: SaleSession = {
      id: uuidv4(),
      projectId,
      showId: 'oneoff',
      deviceId,
      repName,
      startedAt: new Date().toISOString(),
      status: 'active',
      sessionType: 'oneoff',
      stockSnapshot,
    };
    await db.put('sessions', session);
    await setSetting(projectId, 'repName', repName);
    await addAuditEntry(projectId, {
      sessionId: session.id,
      showId: 'oneoff',
      deviceId,
      action: 'session_started',
      entityType: 'session',
      entityId: session.id,
      description: `OneOff Sale started by ${repName}`,
      actorName: repName,
      timestamp: session.startedAt,
    });
    await enqueueSync(projectId, 'session_start', session);
    dispatch({ type: 'SET_ACTIVE_SESSION', payload: session });
    dispatch({ type: 'SET_REP_NAME', payload: repName });
    return session;
  }, [activeProject]);

  return (
    <MerchPadContext.Provider value={{
      state,
      dispatch,
      startSession,
      endSession,
      confirmSale,
      voidLastSale,
      voidSale,
      restoreVoidedSale,
      adjustStock,
      saveProduct,
      deleteProduct,
      saveShow,
      deleteShow,
      getVariantStockStatus,
      getSessionSoldQty,
      getTallyTotal,
      getAuditLog,
      transferStock,
      startOneOffSession,
      saveTeamMember,
      deleteTeamMember,
      getTeamMemberStats,
      recordSellerDebt,
    }}>
      {children}
    </MerchPadContext.Provider>
  );
}
