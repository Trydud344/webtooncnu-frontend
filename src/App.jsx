import { useEffect, useMemo, useRef, useState } from 'react'
import NavBar from '../navbarting/wrappers/NavBar.jsx'
import '../navbarting/nav-bar.css'
import MobileNav, { useNarrow } from './components/MobileNav.jsx'
import GradualBlur from './components/GradualBlur.jsx'
import SiteFooter from './components/SiteFooter.jsx'
import Login from './Login.jsx'
import Inscriere from './pages/Inscriere.jsx'
import Admin from './pages/Admin.jsx'
import Platforma from './pages/Platforma.jsx'
import Echipa from './pages/Echipa.jsx'
import Evenimente from './pages/Evenimente.jsx'
import Editii from './pages/Editii.jsx'
import Acasa from './pages/Acasa.jsx'
import Resurse from './pages/Resurse.jsx'
import AccountButton from './AccountButton.jsx'
import RepairPanel from './components/RepairPanel.jsx'
import { notifyProfile, readSignedIn, subscribeAuth, subscribeProfile, writeSignedIn } from './session.js'
import { VIEWS, PLATFORM_ITEMS, parseRoute, canonicalFor, profilePath } from './router.js'

const ITEMS = VIEWS.filter((v) => v !== 'login' && v !== 'inscriere' && v !== 'admin' && v !== 'platforma').map((v) => ({ label: v, href: `/${v}` }))
const LANDING = new Set(ITEMS.map((item) => item.label))
const RETURN_KEY = 'wtc_return'

function resurseHistory(fromPlatform) {
  return { resurseFrom: fromPlatform ? 'platform' : 'landing' }
}

function resurseOpenedFromPlatform() {
  return window.history.state?.resurseFrom === 'platform'
}

export default function App() {
  // Butonul log in e vizibil doar la varful paginii (scrollY ~ 0).
  // Legat de pozitia de scroll, NU de hover-ul navbarului — ca sa nu intre in loop cu el.
  const [atTop, setAtTop] = useState(true)
  // Vedere curenta: sincronizata cu URL-ul (history API, hosting static).
  // Navbarul e routing="off" (doar emite), URL-ul e construit aici.
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname))
  const [ownProfileId, setOwnProfileId] = useState('')
  const [missing, setMissing] = useState([])
  const [archived, setArchived] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [holdPlatformNav, setHoldPlatformNav] = useState(false)
  const [gapHeight, setGapHeight] = useState(0)
  const pendingHashRef = useRef('')
  const gapRef = useRef(null)
  const view = route.view
  const section = route.section
  const onOwnProfile = view === 'echipa' && Boolean(ownProfileId) && route.profileId === ownProfileId
  const isProfileViewer = view === 'echipa' || (view === 'platforma' && section === 'echipa')
  const platformItems = useMemo(() => PLATFORM_ITEMS.map((item) => (
    item.section === 'echipa' && ownProfileId
      ? { ...item, href: profilePath(ownProfileId) }
      : item
  )), [ownProfileId])

  const openProfile = (id) => {
    const url = profilePath(id)
    const next = parseRoute(url)
    setRoute(next)
    if (window.location.pathname !== next.canonical) window.history.pushState(null, '', next.canonical)
  }

  const navigate = (next, nextSection, historyState = null) => {
    const url = canonicalFor(next, nextSection)
    if (window.location.pathname !== url) window.history.pushState(historyState, '', url)
    else if (historyState) window.history.replaceState(historyState, '', url)
    setRoute(parseRoute(url))
  }

  const go = (detail) => {
    const href = detail && detail.href
    if (!href) {
      navigate('acasa')
      return
    }
    const [rawPath, hash] = href.split('#')
    if (rawPath === '/login') {
      openLogin()
      return
    }
    if (rawPath === '/platforma/echipa') {
      if (ownProfileId) {
        openProfile(ownProfileId)
        return
      }
      if (!readSignedIn()) {
        openLogin()
        return
      }
      fetch('/api/me/profile', { credentials: 'include' })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data?.id) {
            writeSignedIn(false)
            openLogin()
            return
          }
          setOwnProfileId(data.id)
          openProfile(data.id)
        })
        .catch(() => {})
      return
    }
    const next = parseRoute(rawPath)
    if (hash) {
      if (next.canonical === route.canonical) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        document.getElementById(hash)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })
        return
      }
      pendingHashRef.current = hash
    } else if (next.canonical === route.canonical) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
      return
    }
    if (next.view === 'resurse') {
      navigate('resurse', null, resurseHistory(platformNav))
      return
    }
    if (next.view === 'echipa' && next.profileId) {
      setRoute(next)
      if (window.location.pathname !== next.canonical) window.history.pushState(null, '', next.canonical)
      return
    }
    navigate(next.view, next.section)
  }

  // La incarcare: o cale necunoscuta sau cu trailing slash devine ruta canonica.
  // Back/forward din browser resincronizeaza vederea.
  useEffect(() => {
    const { canonical } = parseRoute(window.location.pathname)
    if (window.location.pathname !== canonical) window.history.replaceState(window.history.state, '', canonical)
    const onPop = () => setRoute(parseRoute(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    const load = () => {
      fetch('/api/auth/me', { credentials: 'include' })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          const role = data?.account?.role
          const site = role === 'team' || role === 'jury'
          writeSignedIn(site)
          const locked = site && Boolean(data?.account?.archived)
          setArchived(locked)
          if (!site || locked) setRepairing(false)
          if (!site) {
            setOwnProfileId('')
            setMissing([])
          }
        })
        .catch(() => {
          writeSignedIn(false)
          setArchived(false)
        })
      if (!readSignedIn()) return
      fetch('/api/me/profile', { credentials: 'include' })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          setOwnProfileId(data?.id || '')
          setMissing(Array.isArray(data?.missing) ? data.missing : [])
        })
        .catch(() => {
          setOwnProfileId('')
          setMissing([])
        })
    }
    load()
    const stopAuth = subscribeAuth(load)
    const stopProfile = subscribeProfile(load)
    return () => {
      stopAuth()
      stopProfile()
    }
  }, [])

  useEffect(() => {
    if (view !== 'platforma' || section !== 'echipa' || !ownProfileId) return
    const url = profilePath(ownProfileId)
    const next = parseRoute(url)
    setRoute(next)
    if (window.location.pathname !== next.canonical) window.history.replaceState(null, '', next.canonical)
  }, [view, section, ownProfileId])

  useEffect(() => {
    if (view !== 'login') setHoldPlatformNav(false)
  }, [view])

  useEffect(() => {
    const hash = pendingHashRef.current
    if (hash) {
      pendingHashRef.current = ''
      const id = window.requestAnimationFrame(() => {
        document.getElementById(hash)?.scrollIntoView()
      })
      return () => window.cancelAnimationFrame(id)
    }
    window.scrollTo(0, 0)
    return undefined
  }, [view, section])

  useEffect(() => {
    document.title = 'WebToonCNU — Concurs interjudetean de benzi desenate'
  }, [view])

  useEffect(() => {
    const onScroll = () => setAtTop(window.scrollY < 1)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const onPlatform = view === 'platforma' || onOwnProfile || (view === 'resurse' && resurseOpenedFromPlatform())
  const platformNav = onPlatform || (view === 'login' && holdPlatformNav)
  const isAuthView = view === 'login' || view === 'inscriere'
  const narrow = useNarrow()
  const navItems = platformNav ? platformItems : ITEMS
  const navActive = view === 'login'
    ? '/login'
    : platformNav
      ? (view === 'resurse'
        ? '/resurse'
        : (platformItems.find((item) => item.section === (onOwnProfile ? 'echipa' : section))?.href || '/platforma'))
      : `/${view}`
  const openLogin = () => {
    setHoldPlatformNav(onPlatform)
    navigate('login')
  }
  const enterTeamPlatform = () => {
    fetch('/api/me/profile', { credentials: 'include' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data?.id) {
          navigate('platforma')
          return
        }
        setOwnProfileId(data.id)
        setMissing(Array.isArray(data.missing) ? data.missing : [])
        openProfile(data.id)
      })
      .catch(() => navigate('platforma'))
  }
  const showGap = onPlatform && missing.length > 0 && !archived
  const showArchive = archived

  useEffect(() => {
    const node = gapRef.current
    if (!node || (!showGap && !showArchive)) {
      setGapHeight(0)
      return undefined
    }
    const measure = () => setGapHeight(Math.ceil(node.getBoundingClientRect().height))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [showGap, showArchive, missing])

  return (
    <div
      className={[isProfileViewer ? 'team-shell' : 'app-shell', isAuthView ? 'no-nav-highlight' : '', showGap || showArchive ? 'has-gap' : ''].filter(Boolean).join(' ') || undefined}
      style={gapHeight ? { '--gap-height': `${gapHeight}px` } : undefined}
    >
      {narrow ? (
        <MobileNav items={navItems} active={navActive} onEvent={go} />
      ) : (
        <NavBar
          items={navItems}
          routing="off"
          active={navActive}
          onEvent={go}
        />
      )}
      <AccountButton
        atTop={atTop}
        active={isAuthView}
        onLogin={() => {
          if (view === 'echipa') sessionStorage.setItem(RETURN_KEY, window.location.pathname)
          else sessionStorage.removeItem(RETURN_KEY)
          if (view === 'login') {
            setHoldPlatformNav(false)
            navigate('acasa')
            return
          }
          openLogin()
        }}
        onPlatform={!platformNav && LANDING.has(view) ? () => navigate('platforma') : undefined}
      />
      {/* Blur full-width: target="page" = fixed pe viewport, 100% latime.
          Navbarul sta deasupra (z 500 vs 150) -> neafectat. */}
      <GradualBlur
        target="page"
        position="top"
        height="6rem"
        strength={2}
        divCount={10}
        curve="bezier"
        exponential={true}
        opacity={1}
        zIndex={50}
      />
      {showArchive ? (
        <div className="platform-gap" ref={gapRef}>
          <div className="platform-gap-row">
            <span>Acest cont a fost arhivat deoarece ediția la care s-a înscris s-a încheiat. Creează un cont nou pentru a participa la ediția curentă.</span>
            <button type="button" className="team-edit" onClick={() => navigate('inscriere')}>înscriere</button>
          </div>
        </div>
      ) : null}
      {showGap ? (
        <div className="platform-gap" ref={gapRef} role="alert">
          <div className="platform-gap-row">
            <span>!!! Lipsesc date obligatorii. Echipa nu va intra în faza de jurizare. !!!</span>
            <button type="button" className="team-edit" onClick={() => setRepairing(true)}>repara acum</button>
          </div>
          <p className="platform-gap-fields">
            Lipsesc: {missing.join(', ')}.
          </p>
        </div>
      ) : null}
      {repairing && !archived ? (
        <RepairPanel
          onClose={() => setRepairing(false)}
          onSaved={(nextMissing) => {
            setMissing(nextMissing)
            notifyProfile()
            if (!nextMissing.length) setRepairing(false)
          }}
        />
      ) : null}
      <div key={view === 'echipa' ? `echipa-${route.profileId}` : view === 'platforma' ? `platforma-${section}` : view} className="view-enter">
      {view === 'admin' ? (
        <Admin />
      ) : view === 'echipa' ? (
        <Echipa profileId={route.profileId} onRepair={!archived ? () => setRepairing(true) : undefined} />
      ) : view === 'platforma' && section === 'echipa' ? (
        <Echipa onRepair={!archived ? () => setRepairing(true) : undefined} />
      ) : view === 'platforma' && section === 'noutati' ? (
        <Platforma
          onOpenResources={() => navigate('resurse', null, resurseHistory(true))}
          onOpenWork={() => {
            const land = (id) => {
              openProfile(id)
              window.location.hash = 'lucrare'
            }
            if (!readSignedIn()) {
              openLogin()
              return
            }
            if (ownProfileId) {
              land(ownProfileId)
              return
            }
            fetch('/api/me/profile', { credentials: 'include' })
              .then((response) => (response.ok ? response.json() : null))
              .then((data) => {
                if (!data?.id) {
                  writeSignedIn(false)
                  openLogin()
                  return
                }
                setOwnProfileId(data.id)
                land(data.id)
              })
              .catch(() => openLogin())
          }}
        />
      ) : view === 'platforma' ? (
        <main className="page">
          <section className="board" aria-label="galerie" />
        </main>
      ) : view === 'login' ? (
        <Login
          onBack={() => navigate('acasa')}
          onSignup={() => navigate('inscriere')}
          onEnter={(account) => {
            const back = sessionStorage.getItem(RETURN_KEY)
            sessionStorage.removeItem(RETURN_KEY)
            if (account?.role === 'jury') {
              if (back) {
                window.history.pushState(null, '', back)
                setRoute(parseRoute(back))
                return
              }
              navigate('acasa')
              return
            }
            enterTeamPlatform()
          }}
        />
      ) : view === 'inscriere' ? (
        <Inscriere onBack={() => navigate('acasa')} onEnter={enterTeamPlatform} />
      ) : view === 'evenimente' ? (
        <Evenimente />
      ) : view === 'editii' ? (
        <Editii onSignup={() => navigate('inscriere')} />
      ) : view === 'resurse' ? (
        <Resurse />
      ) : view === 'contact' ? (
      <main className="page">
        <header className="hero">
          <h1>contact</h1>
          <p className="lede">
            <a href="mailto:webtooncnu@gmail.com">webtooncnu@gmail.com</a>
          </p>
        </header>
      </main>
      ) : view !== 'acasa' ? (
      <main className="page">
        <header className="hero">
          <h1>{view}</h1>
          <p className="lede">
            În lucru — materialele sunt încă pe site-ul actual,{' '}
            <a href="https://www.cnutoons.com">cnutoons.com</a>.
          </p>
        </header>
      </main>
      ) : (
        <Acasa onSignup={() => navigate('inscriere')} />
      )}
      </div>
      {!isProfileViewer ? (
        <SiteFooter
          activeHref={route.canonical}
          onNavigate={(href) => go({ href })}
        />
      ) : null}
    </div>
  )
}
