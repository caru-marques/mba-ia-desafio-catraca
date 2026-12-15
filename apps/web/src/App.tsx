import { EventManage } from './pages/EventManage';
import { Login } from './pages/Login';
import { Account } from './pages/Account';
import { MyTickets } from './pages/MyTickets';
import { Organizer } from './pages/Organizer';
import { Storefront } from './pages/Storefront';
import { usePath } from './router';
import { SessionProvider } from './session';

export default function App() {
  return (
    <SessionProvider>
      <Router />
    </SessionProvider>
  );
}

function Router() {
  const path = usePath();

  if (path === '/login') return <Login />;
  if (path === '/account') return <Account />;
  if (path === '/me/tickets') return <MyTickets />;
  if (path === '/manage') return <Organizer />;
  if (path.startsWith('/manage/')) {
    return <EventManage eventId={path.slice('/manage/'.length)} />;
  }
  return <Storefront />;
}
