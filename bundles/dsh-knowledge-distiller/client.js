window.__ModuleLoader__.load({
  id: 'dsh-knowledge-distiller',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'knowledgeDistiller'
    const en = {
      summary: 'Self-improve: tool errors {errors} · correction signals {corrections} · knowledge calls {knowledgeActions}',
      hint: 'Self-improvement signals for this session. Tool errors and correction signals are auto-capture candidates; knowledge calls count distill and curate calls.',
      'view.label': 'Self-improve',
      'view.title': 'Self-improvement',
      'view.description': 'Signals auto-captured in this session and the managed skill ledger.',
      'view.errors': 'Tool errors',
      'view.corrections': 'Correction signals',
      'view.knowledgeCalls': 'Knowledge calls',
      'view.skills': 'Managed skills',
      'view.noSkills': 'No managed skills yet.',
      'view.skillsLoading': 'Loading managed skills…',
      'view.skillsError': 'Could not load managed skills: {message}',
      'view.refresh': 'Refresh',
      'view.origin': 'Origin: {origin}',
      'view.useCount': 'Used {count}×',
      'view.unused': 'Not used yet',
      'view.retirementCandidate': 'Retirement candidate: {codes}',
      'view.retirementReview': 'Retirement review: {code} — {reason}',
      'view.status.active': 'Active',
      'view.status.retired': 'Retired',
      'view.supersededBy': 'Replaced by: {name}',
      'view.note': 'Tool errors and correction signals are auto-captured to the inbox. Skills are created by knowledge distill and updated by curate with the six-verb lifecycle: Use / Improve / Strengthen / Consolidate / Organize / Retire.',
      'view.loading': 'Loading self-improvement data…',
      'lifecycle.keep-using': 'Use',
      'lifecycle.improve': 'Improve',
      'lifecycle.strengthen': 'Strengthen',
      'lifecycle.consolidate': 'Consolidate',
      'lifecycle.organize': 'Organize',
      'lifecycle.retire': 'Retire',
    }
    const ja = {
      summary: '自己改善: ツール失敗 {errors}・修正指示 {corrections}・知識呼び出し {knowledgeActions}',
      hint: 'このセッションの自己改善シグナル。ツール失敗と修正指示は自動キャプチャの候補、知識呼び出しは knowledge の蒸留・整理を呼んだ回数です。',
      'view.label': '自己改善',
      'view.title': '自己改善',
      'view.description': 'このセッションで自動キャプチャされたシグナルと、管理下の全スキルです。',
      'view.errors': 'ツール失敗',
      'view.corrections': '修正指示',
      'view.knowledgeCalls': '知識呼び出し',
      'view.skills': '管理下のスキル',
      'view.noSkills': '管理下のスキルはまだありません。',
      'view.skillsLoading': '管理下のスキルを読み込み中…',
      'view.skillsError': '管理下のスキルを読み込めませんでした: {message}',
      'view.refresh': '更新',
      'view.origin': '由来: {origin}',
      'view.useCount': '使用 {count}回',
      'view.unused': '未使用',
      'view.retirementCandidate': '退役候補: {codes}',
      'view.retirementReview': '退役レビュー: {code} — {reason}',
      'view.status.active': '有効',
      'view.status.retired': '退役',
      'view.supersededBy': '置換先: {name}',
      'view.note': 'ツール失敗と修正指示は自動でinboxへ記録されます。スキルは knowledge ツールの distill で作成され、curate で6動詞（使用・改良・強化・統合・整理・退役）の状態になります。',
      'view.loading': '自己改善データを読み込み中…',
      'lifecycle.keep-using': '使用',
      'lifecycle.improve': '改良',
      'lifecycle.strengthen': '強化',
      'lifecycle.consolidate': '統合',
      'lifecycle.organize': '整理',
      'lifecycle.retire': '退役',
    }

    function KnowledgeDistillerDock({ useProjection, t }) {
      const state = useProjection('knowledgeDistiller')
      const hintId = React.useId ? React.useId() : 'knowledge-distiller-hint'
      if (state === undefined || state === null) return null
      const hasActivity = state.errors + state.corrections + state.knowledgeActions > 0
      return h('div', {
        title: t('hint'),
        'aria-describedby': hintId,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          width: 'fit-content',
          maxWidth: '100%',
          padding: '3px 10px',
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '999px',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: '12px',
          lineHeight: 1.4,
          fontVariantNumeric: 'tabular-nums',
        },
      },
      h('span', {
        'aria-hidden': true,
        style: {
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          flex: '0 0 auto',
          background: hasActivity
            ? 'var(--dsw-alias-brand-primary)'
            : 'var(--dsw-alias-state-idle-primary)',
        },
      }),
      h('span', null, t('summary', state)),
      h('span', {
        id: hintId,
        style: {
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
        },
      }, t('hint')))
    }

    function Metric({ label, value }) {
      return h('div', {
        style: {
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '12px',
          background: 'var(--dsw-alias-bg-layer-1)',
          padding: '14px 16px',
        },
      },
      h('div', {
        style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', lineHeight: 1.4 },
      }, label),
      h('div', {
        style: {
          marginTop: '6px',
          color: 'var(--dsw-alias-label-primary)',
          fontSize: '28px',
          fontWeight: 600,
          lineHeight: 1.2,
          fontVariantNumeric: 'tabular-nums',
        },
      }, String(value)))
    }

    function LifecycleBadge({ lifecycle, retired, t }) {
      const isRetired = lifecycle === 'retire' || lifecycle === 'consolidate' || retired === true
      return h('span', {
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          padding: '2px 8px',
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '999px',
          background: 'var(--dsw-alias-bg-layer-2)',
          color: isRetired
            ? 'var(--dsw-alias-label-secondary)'
            : 'var(--dsw-alias-brand-primary)',
          fontSize: '12px',
          lineHeight: 1.4,
        },
      }, t(`lifecycle.${lifecycle}`))
    }

    function SkillRow({ skill, t }) {
      return h('div', {
        style: {
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '10px',
          background: 'var(--dsw-alias-bg-layer-1)',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        },
      },
      h('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        },
      },
      h('div', {
        style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      },
      h('span', {
        style: { fontSize: '14px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      }, skill.name),
      h(LifecycleBadge, { lifecycle: skill.lifecycle, retired: skill.status === 'retired', t })),
      h('span', {
        style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
      }, t(`view.status.${skill.status}`))),
      skill.description
        ? h('div', {
          style: { fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' },
        }, skill.description)
        : null,
      skill.origin
        ? h('div', {
          style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
        }, t('view.origin', { origin: skill.origin }))
        : null,
      h('div', {
        style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
      }, skill.useCount > 0 ? t('view.useCount', { count: skill.useCount }) : t('view.unused')),
      skill.retirementCandidates?.length > 0
        ? h('div', {
          style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
        }, t('view.retirementCandidate', { codes: skill.retirementCandidates.map(item => item.code).join(', ') }))
        : null,
      skill.retirementReview
        ? h('div', {
          style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
        }, t('view.retirementReview', { code: skill.retirementReview.reasonCode, reason: skill.retirementReview.reason }))
        : null,
      skill.supersededBy
        ? h('div', {
          style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
        }, t('view.supersededBy', { name: skill.supersededBy }))
        : null)
    }

    function KnowledgeDistillerView({ useProjection, t, loadLedger }) {
      const state = useProjection('knowledgeDistiller')
      const [ledgerState, setLedgerState] = React.useState({ status: 'loading', skills: [] })
      const loadRef = React.useRef(loadLedger)
      loadRef.current = loadLedger
      const refresh = React.useCallback(() => {
        setLedgerState(previous => ({ status: 'loading', skills: previous.skills ?? [] }))
        Promise.resolve()
          .then(() => loadRef.current ? loadRef.current() : { skills: [] })
          .then(snapshot => {
            setLedgerState({
              status: 'ready',
              skills: Array.isArray(snapshot?.skills) ? snapshot.skills : [],
            })
          })
          .catch(error => {
            setLedgerState(previous => ({ status: 'error', skills: previous.skills ?? [], message: String(error) }))
          })
      }, [])
      React.useEffect(() => {
        refresh()
      }, [refresh, state])
      if (state === undefined || state === null) {
        return h('div', {
          style: {
            padding: '24px',
            color: 'var(--dsw-alias-label-secondary)',
            fontSize: '14px',
          },
        }, t('view.loading'))
      }
      const skills = ledgerState.status === 'ready'
        ? ledgerState.skills.slice().sort((a, b) => {
          const left = `${a.origin ?? ''}\u0000${a.name}`
          const right = `${b.origin ?? ''}\u0000${b.name}`
          return left.localeCompare(right)
        })
        : []
      const skillsContent = ledgerState.status === 'loading'
        ? h('p', {
          style: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '13px' },
        }, t('view.skillsLoading'))
        : ledgerState.status === 'error'
          ? h('p', {
            style: { margin: 0, color: 'var(--dsw-alias-state-error-primary)', fontSize: '13px' },
          }, t('view.skillsError', { message: ledgerState.message }))
          : skills.length === 0
            ? h('p', {
              style: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '13px' },
            }, t('view.noSkills'))
            : h('div', {
              style: { display: 'flex', flexDirection: 'column', gap: '8px' },
            }, skills.map(skill => h(SkillRow, { key: skill.name, skill, t })))
      return h('div', {
        style: {
          padding: '24px',
          maxWidth: '860px',
          margin: '0 auto',
          color: 'var(--dsw-alias-label-primary)',
          fontSize: '14px',
          lineHeight: 1.5,
        },
      },
      h('h2', {
        style: { margin: '0 0 6px', fontSize: '20px', fontWeight: 600 },
      }, t('view.title')),
      h('p', {
        style: { margin: '0 0 18px', color: 'var(--dsw-alias-label-secondary)' },
      }, t('view.description')),
      h('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '12px',
        },
      },
      h(Metric, { label: t('view.errors'), value: state.errors }),
      h(Metric, { label: t('view.corrections'), value: state.corrections }),
      h(Metric, { label: t('view.knowledgeCalls'), value: state.knowledgeActions })),
      h('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          margin: '24px 0 8px',
        },
      },
      h('h3', {
        style: { margin: 0, fontSize: '16px', fontWeight: 600 },
      }, `${t('view.skills')} (${skills.length})`),
      h('button', {
        type: 'button',
        onClick: refresh,
        style: {
          padding: '3px 8px',
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '6px',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: '12px',
          cursor: 'pointer',
        },
      }, t('view.refresh'))),
      skillsContent,
      h('p', {
        style: {
          margin: '18px 0 0',
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: '13px',
        },
      }, t('view.note')))
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.commands'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, ja }), 'knowledge-distiller: locale')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'knowledge-distiller-status',
          order: 20,
          locale: NS,
        }, KnowledgeDistillerDock))
        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: 'knowledge-distiller',
          order: 20,
          label: () => t('view.label'),
          locale: NS,
          inject: (sessionId) => ({
            loadLedger: async () => {
              const result = await ctx.remote.commands.execute(sessionId, '/knowledge-status', [])
              if (!result.ok) {
                throw new Error(`${result.error.message} (${result.error.code})`)
              }
              const commandResult = result.value?.result
              if (commandResult?.kind !== 'success' || typeof commandResult.text !== 'string') {
                throw new Error(commandResult?.text ?? 'knowledge-status returned no result')
              }
              return JSON.parse(commandResult.text)
            },
          }),
        }, KnowledgeDistillerView))
      },
    }
  },
})
