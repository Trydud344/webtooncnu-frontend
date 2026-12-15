import { useEffect, useState } from 'react'
import { readSignedIn, subscribeAuth } from '../session.js'
import WorkFolder from '../components/WorkFolder.jsx'

export default function Lucrare({ onBack, onLogin, onRepair }) {
  const [signedIn, setSignedIn] = useState(readSignedIn)

  useEffect(() => {
    setSignedIn(readSignedIn())
    return subscribeAuth(() => setSignedIn(readSignedIn()))
  }, [])

  if (!signedIn) {
    return (
      <main className="page work-page">
        <section className="board flush">
          <p>Intră în contul echipei ca să încarci lucrarea.</p>
          {onLogin ? (
            <p>
              <button type="button" className="text-btn" onClick={onLogin}>
                log in
              </button>
            </p>
          ) : null}
        </section>
      </main>
    )
  }

  return (
    <main className="page work-page">
      {onBack ? (
        <div className="work-back-row">
          <button type="button" className="work-btn work-btn--muted" onClick={onBack}>
            ← echipa mea
          </button>
        </div>
      ) : null}
      <WorkFolder onRepair={onRepair} />
    </main>
  )
}
