import { useRouter } from './router'
import { CheckInScreen } from './screens/CheckIn'
import { LeaderSignInScreen } from './screens/LeaderSignIn'
import { SyncSignInScreen } from './screens/SyncSignIn'
import { LeaderAppScreen } from './screens/App/Shell'
import { UpdateToast } from './components/UpdateToast'

function Screen() {
  const { route } = useRouter()
  switch (route) {
    case '/leaders':
      return <LeaderSignInScreen />
    case '/signin':
      return <SyncSignInScreen />
    case '/app':
      return <LeaderAppScreen />
    case '/':
      return <CheckInScreen />
  }
}

export function App() {
  return (
    <>
      <Screen />
      <UpdateToast />
    </>
  )
}
