import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { setAudioSession } from './audio/beep'
import { Lab } from './lab/Lab'
import { DanceLab } from './lab/dance/DanceLab'
import { Home } from './screens/Home'
import { Settings } from './screens/Settings'
import { Rhythm } from './screens/Rhythm'
import { Collection } from './screens/Collection'
import { Demo } from './screens/Demo'
import { Videos } from './screens/Videos'
import { Import } from './screens/Import'
import { Split } from './screens/Split'
import { Naming } from './screens/Naming'
import { Library } from './library/Library'
import { Composer } from './library/Composer'
import { Choreos } from './dance/Choreos'
import { ChoreoScreen } from './dance/ChoreoScreen'
import { DanceSplit } from './dance/DanceSplit'
import { MusicSplit } from './dance/MusicSplit'
import { MusicMatch } from './dance/MusicMatch'
import { Compare } from './dance/Compare'
import { AddTube, TubePractice } from './dance/Tube'
import { DanceWorkout } from './dance/Workout'
import { Film } from './dance/Film'
import { Listen, Practice } from './dance/Practice'
import { SessionScreen } from './player/SessionScreen'

export function App() {
  const { pathname } = useLocation()
  const place = pathname.startsWith('/seance/') ? 'session' : pathname.startsWith('/danse') ? 'dance' : 'other'
  // La danse prend la main sur le son de l'iPad. En sortant, on la rend : sinon une séance coupe la musique d'une autre app.
  useEffect(() => { if (place !== 'dance') setAudioSession(place === 'session' ? 'music' : 'auto') }, [place])
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/reglages" element={<Settings />} />
        <Route path="/bibliotheque" element={<Library />} />
        <Route path="/composer/:id" element={<Composer />} />
        <Route path="/import" element={<Import />} />
        <Route path="/videos" element={<Videos />} />
        <Route path="/decoupage/:sourceId" element={<Split />} />
        <Route path="/nommer/:sourceId" element={<Naming />} />
        <Route path="/mon-rythme" element={<Rhythm />} />
        <Route path="/collection" element={<Collection />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/seance/:workoutId" element={<SessionScreen />} />
        <Route path="/danse" element={<Choreos />} />
        <Route path="/danse/:choreoId" element={<ChoreoScreen />} />
        <Route path="/danse/decoupage/:videoId" element={<DanceSplit />} />
        <Route path="/danse/musique/:trackId" element={<MusicSplit />} />
        <Route path="/danse/ecouter/:trackId" element={<Listen />} />
        <Route path="/danse/youtube/:choreoId" element={<AddTube />} />
        <Route path="/danse/youtube/:choreoId/:songId" element={<TubePractice />} />
        <Route path="/danse/caler/:videoId" element={<MusicMatch />} />
        <Route path="/danse/repeter/:choreoId" element={<Practice />} />
        <Route path="/danse/filmer/:choreoId" element={<Film />} />
        <Route path="/danse/prise/:takeId" element={<Compare />} />
        <Route path="/lab" element={<Lab />} />
        <Route path="/lab/danse" element={<DanceLab />} />
        <Route path="*" element={<Home />} />
      </Routes>
      <DanceWorkout />
    </>
  )
}
