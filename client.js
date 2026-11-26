// Client half of @local/opencode-go-sync.
// Hand-written lazy-CJS browser bundle: it only REGISTERS the factory with
// the client module loader; the body runs at materialization. It mounts the
// opencodeGoSync Typert Remote, registers a settings.section sidebar entry
// (id 'opencode-go-sync', order 42), and renders the sync status card:
// refresh button, sync status line, plan usage bars, and the synced model
// list. No JSX, no build step, no external dependencies.
window.__ModuleLoader__.load({
  id: '@local/opencode-go-sync',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const h = React.createElement;

    const NS = 'settings.opencodeGoSync';
    const inject = ['slots', 'locale', 'remote'];

    // Dictionaries copied verbatim from plugin/locale/zh.json and
    // plugin/locale/en.json (settings.opencodeGoSync section). Keys must
    // stay in sync with those files — do not invent new keys here.
    // FLAT dotted keys are required: the client locale service resolves
    // translations by literal key lookup (dicts.get(locale)?.[key]) and
    // never walks nested objects, so a nested dict would leave every
    // dotted key untranslated (live-verified 2026-11-26).
    const zh = {
      navLabel: 'OpenCode Go',
      title: 'OpenCode Go 模型同步',
      refresh: '立即刷新',
      refreshing: '刷新中…',
      lastSync: '上次同步',
      never: '从未同步',
      'source.live': '实时',
      'source.cache': '缓存',
      'source.none': '无数据',
      'error.title': '同步出错',
      'usage.title': '套餐用量',
      'usage.rolling': '滚动窗口',
      'usage.weekly': '每周',
      'usage.monthly': '每月',
      'usage.resetsAt': '重置时间',
      'usage.unavailable': '用量不可用',
      'usage.missingCredential': '未找到 API key 凭据。请在凭据页配置 OPENCODE_GO_API_KEY 后查看用量。',
      'models.title': '模型列表',
      'models.empty': '还没有同步到模型',
      'badge.limitedRegions': '区域限制',
      'badge.new': '新增',
      retry: '重试',
      loading: '加载中…',
    };

    const en = {
      navLabel: 'OpenCode Go',
      title: 'OpenCode Go model sync',
      refresh: 'Refresh now',
      refreshing: 'Refreshing…',
      lastSync: 'Last synced',
      never: 'Never',
      'source.live': 'Live',
      'source.cache': 'Cache',
      'source.none': 'No data',
      'error.title': 'Sync error',
      'usage.title': 'Plan usage',
      'usage.rolling': 'Rolling window',
      'usage.weekly': 'Weekly',
      'usage.monthly': 'Monthly',
      'usage.resetsAt': 'Resets',
      'usage.unavailable': 'Usage unavailable',
      'usage.missingCredential': 'No API key credential found. Add OPENCODE_GO_API_KEY on the credentials page to see usage.',
      'models.title': 'Models',
      'models.empty': 'No models synced yet',
      'badge.limitedRegions': 'Region limited',
      'badge.new': 'New',
      retry: 'Retry',
      loading: 'Loading…',
    };

    // Client-side Typert Remote contribution. Result codecs are strict
    // passthrough parsers: the Host validates business results before they
    // cross the wire; this side only needs the descriptor shapes to mount
    // and call. (Every result codec must be strict — the generated client
    // Remote binder rejects src-json results at mount time.)
    const passthrough = () => ({ parse(value) { return value; } });
    const strict = () => ({ mode: 'strict', typeSymbol: 'json', schema: passthrough(), create: () => passthrough() });
    const DESCRIPTOR = (method, parameters) => ({
      id: `@local/opencode-go-sync#opencodeGoSync/${method}`,
      service: 'opencodeGoSync',
      namespace: 'opencodeGoSync',
      method,
      invocation: { kind: 'direct' },
      parameters: parameters.map(p => ({
        name: p, wire: p, source: 'json',
        codec: { mode: 'strict', typeSymbol: 'json', schema: passthrough() },
      })),
      result: strict(),
    });
    const TYPERT_REMOTE = {
      package: '@local/opencode-go-sync',
      descriptors: [
        DESCRIPTOR('status', []),
        DESCRIPTOR('refresh', []),
        DESCRIPTOR('usage', []),
      ],
    };

    // The Typert client Remote wraps every result in an {ok, value}
    // envelope (ok:false carries error.message); unwrap or throw so the UI
    // only ever sees business values.
    function unwrapRemote(result) {
      if (result && result.ok === false) {
        throw new Error((result.error && result.error.message) || '');
      }
      return result && result.value !== undefined ? result.value : result;
    }

    // Theme-token-only styles (no literal colors), following the Plugin
    // Manager management-list visual language.
    const styles = {
      wrap: { maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 14, padding: '8px 0' },
      header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      title: { fontSize: 16, fontWeight: 600, margin: 0 },
      hint: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 13, lineHeight: 1.6, margin: 0 },
      card: { border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-3)', borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 },
      cardTitle: { fontSize: 13, fontWeight: 600, margin: 0, color: 'var(--dsw-alias-label-primary)' },
      meta: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, margin: 0 },
      errorText: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 13, lineHeight: 1.6, margin: 0 },
      banner: { border: '1px solid var(--dsw-alias-state-error-primary)', background: 'var(--dsw-alias-bg-layer-3)', borderRadius: 10, padding: '10px 14px', fontSize: 13, lineHeight: 1.6, display: 'flex', flexDirection: 'column', gap: 4 },
      badge: { fontSize: 11, borderRadius: 999, padding: '2px 9px', border: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
      badgeWarn: { color: 'var(--dsw-alias-state-warn-primary)', borderColor: 'var(--dsw-alias-state-warn-primary)' },
      badgeOk: { color: 'var(--dsw-alias-state-business-primary)', borderColor: 'var(--dsw-alias-state-business-primary)' },
      barRow: { display: 'flex', flexDirection: 'column', gap: 3 },
      barHead: { display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--dsw-alias-label-secondary)', gap: 8 },
      barTrack: { height: 8, borderRadius: 4, background: 'var(--dsw-alias-bg-layer-1)', overflow: 'hidden' },
      barFill: { height: '100%', borderRadius: 4, background: 'var(--dsw-alias-state-business-primary)', transition: 'width .2s ease' },
      button: { border: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-primary)', font: 'inherit', cursor: 'pointer', background: 'transparent', borderRadius: 6, padding: '5px 12px' },
      buttonPrimary: { border: '1px solid var(--dsw-alias-state-business-primary)', color: 'var(--dsw-alias-state-business-primary)' },
      buttonDisabled: { opacity: 0.45, cursor: 'not-allowed' },
      modelRow: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13, padding: '6px 0', borderTop: '1px solid var(--dsw-alias-border-l2)' },
      modelName: { fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      modelId: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 },
      modelCtx: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12, marginLeft: 'auto' },
    };

    function fmtTime(iso) {
      if (!iso) return null;
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      return d.toLocaleString();
    }

    function fmtTokens(n) {
      if (typeof n !== 'number' || !Number.isFinite(n) || n < 1) return null;
      if (n >= 1000000) {
        const v = n / 1000000;
        return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + 'M';
      }
      if (n >= 1000) {
        const v = n / 1000;
        return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + 'K';
      }
      return String(n);
    }

    function SourceBadge(props) {
      const { t, source } = props;
      const key = source === 'live' || source === 'cache' ? source : 'none';
      const tone = key === 'live' ? styles.badgeOk : key === 'cache' ? {} : styles.badgeWarn;
      return h('span', { style: { ...styles.badge, ...tone } }, t('source.' + key));
    }

    function UsageBar(props) {
      const { t, label, windowData } = props;
      const percent = windowData && typeof windowData.percent === 'number' ? windowData.percent : null;
      const pct = percent === null ? 0 : Math.max(0, Math.min(100, percent));
      const resets = fmtTime(windowData && windowData.resetsAt);
      return h('div', { style: styles.barRow },
        h('div', { style: styles.barHead },
          h('span', null, label),
          h('span', null,
            (percent === null ? '—' : percent + '%') +
            (resets ? ' · ' + t('usage.resetsAt') + ': ' + resets : ''),
          ),
        ),
        h('div', { style: styles.barTrack },
          h('div', { style: { ...styles.barFill, width: pct + '%' } }),
        ),
      );
    }

    function ModelRow(props) {
      const { t, model } = props;
      const ctx = fmtTokens(model && model.contextWindow);
      return h('div', { style: styles.modelRow },
        h('span', { style: styles.modelName }, (model && model.name) || (model && model.id) || '?'),
        h('span', { style: styles.modelId }, (model && model.id) || ''),
        model && model.limitedRegions === true
          ? h('span', { style: { ...styles.badge, ...styles.badgeWarn } }, t('badge.limitedRegions'))
          : null,
        model && model.isNew === true
          ? h('span', { style: { ...styles.badge, ...styles.badgeOk } }, t('badge.new'))
          : null,
        ctx ? h('span', { style: styles.modelCtx }, ctx) : null,
      );
    }

    function SyncPage(props) {
      const { t, api } = props;
      const [status, setStatus] = React.useState(null);
      const [usage, setUsage] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [failures, setFailures] = React.useState(0);
      const [refreshing, setRefreshing] = React.useState(false);

      const load = React.useCallback(async () => {
        try {
          const remote = await api();
          if (!remote) throw new Error('');
          const [st, us] = await Promise.all([
            remote.status().then(unwrapRemote),
            remote.usage().then(unwrapRemote),
          ]);
          setStatus(st);
          setUsage(us);
          setError(null);
          setFailures(0);
        } catch (err) {
          setFailures(prev => prev + 1);
          setError(String((err && err.message) || ''));
        }
      }, [api]);

      // Initial load.
      React.useEffect(() => { load(); }, [load]);

      // Poll every 30s; stop after 3 consecutive failures (retry button
      // resets the counter). Interval is cleaned up on unmount.
      React.useEffect(() => {
        if (failures >= 3) return undefined;
        const timer = setInterval(load, 30000);
        return () => clearInterval(timer);
      }, [load, failures]);

      const onRefresh = React.useCallback(async () => {
        if (refreshing) return;
        setRefreshing(true);
        try {
          const remote = await api();
          if (!remote) throw new Error('');
          unwrapRemote(await remote.refresh());
        } catch (err) {
          setError(String((err && err.message) || ''));
        } finally {
          setRefreshing(false);
        }
        await load();
      }, [api, load, refreshing]);

      const models = Array.isArray(status && status.models) ? status.models : [];
      const usageAvailable = usage && usage.available === true;

      return h('div', { style: styles.wrap },
        // 1. Title + refresh button
        h('div', { style: styles.header },
          h('h2', { style: styles.title }, t('title')),
          h('button', {
            style: { ...styles.button, ...styles.buttonPrimary, ...(refreshing ? styles.buttonDisabled : {}) },
            disabled: refreshing,
            onClick: onRefresh,
          }, refreshing ? t('refreshing') : t('refresh')),
        ),

        // Initial loading state
        status === null && error === null
          ? h('p', { style: styles.hint }, t('loading'))
          : null,

        // Load failure (with retry once polling has stopped)
        error !== null
          ? h('div', { style: styles.banner },
              h('p', { style: styles.errorText }, error ? t('error.title') + ': ' + error : t('error.title')),
              failures >= 3
                ? h('div', null,
                    h('button', {
                      style: styles.button,
                      onClick: () => { setFailures(0); load(); },
                    }, t('retry')),
                  )
                : null,
            )
          : null,

        // 2. Status line: last sync time + source badge
        status !== null
          ? h('div', { style: styles.card },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('span', { style: styles.meta },
                  t('lastSync') + ': ' + (fmtTime(status.syncedAt) || t('never')),
                ),
                h(SourceBadge, { t, source: status.source }),
                status.route ? h('span', { style: styles.meta }, status.route) : null,
              ),
              status.lastError
                ? h('p', { style: styles.errorText }, t('error.title') + ': ' + status.lastError)
                : null,
            )
          : null,

        // 3. Usage section
        usage !== null
          ? h('div', { style: styles.card },
              h('h3', { style: styles.cardTitle }, t('usage.title')),
              usageAvailable
                ? h(React.Fragment, null,
                    h(UsageBar, { t, label: t('usage.rolling'), windowData: usage.rolling }),
                    h(UsageBar, { t, label: t('usage.weekly'), windowData: usage.weekly }),
                    h(UsageBar, { t, label: t('usage.monthly'), windowData: usage.monthly }),
                  )
                : h('p', { style: styles.hint },
                    usage && usage.reason === 'missing-credential'
                      ? t('usage.missingCredential')
                      : t('usage.unavailable'),
                  ),
            )
          : null,

        // 4. Model list
        status !== null
          ? h('div', { style: styles.card },
              h('h3', { style: styles.cardTitle }, t('models.title')),
              models.length === 0
                ? h('p', { style: styles.hint }, t('models.empty'))
                : models.map(m => h(ModelRow, { key: m.id, t, model: m })),
            )
          : null,
      );
    }

    function apply(ctx) {
      const mountReady = ctx.remote.$mount(TYPERT_REMOTE);
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), '@local/opencode-go-sync: dictionaries');
      const t = ctx.locale.bind(NS);

      const api = async () => {
        await mountReady;
        const remote = ctx.get('remote.opencodeGoSync');
        return remote || null;
      };
      const injected = () => ({ t, api });

      // Error boundary: any render crash inside the page becomes a VISIBLE
      // diagnostic instead of a blank content column.
      class SyncPageBoundary extends React.Component {
        constructor(props) {
          super(props);
          this.state = { error: null };
        }
        static getDerivedStateFromError(error) {
          return { error };
        }
        render() {
          if (this.state.error !== null) {
            const err = this.state.error;
            return h('div', {
              style: {
                padding: 16,
                border: '1px solid var(--dsw-alias-state-error-primary)',
                borderRadius: 10,
                color: 'var(--dsw-alias-state-error-primary)',
                fontSize: 13,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
              },
            },
              h('p', { style: { margin: 0, fontWeight: 600 } }, this.props.t ? this.props.t('error.title') : ''),
              h('p', { style: { margin: '8px 0 0' } }, String((err && err.message) || err)),
              h('p', { style: { margin: '8px 0 0', opacity: 0.75 } }, String((err && err.stack) || '').slice(0, 1200)),
            );
          }
          return h(SyncPage, this.props);
        }
      }

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'opencode-go-sync',
        order: 42,
        label: () => t('navLabel'),
        locale: NS,
        inject: injected,
      }, SyncPageBoundary));
    }

    exports.NS = NS;
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
