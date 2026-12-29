import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ConfigProvider, App } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuth } from './stores/auth'
import { Login } from './pages/Login'
import { Counter } from './pages/Counter'
import './styles.css'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 3000 } } })
function Router() {
  const session = useAuth(s => s.session)
  return <Routes>
    <Route path='/login' element={session ? <Navigate to='/tables' replace /> : <Login />} />
    <Route path='/tables' element={session ? <Counter /> : <Navigate to='/login' replace />} />
    <Route path='*' element={<Navigate replace to={session ? '/tables' : '/login'} />} />
  </Routes>
}

createRoot(document.getElementById('root')!).render(
  <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#10634e', borderRadius: 9 } }}>
    <App>
      <QueryClientProvider client={client}>
        <BrowserRouter><Router /></BrowserRouter>
      </QueryClientProvider>
    </App>
  </ConfigProvider>,
)
