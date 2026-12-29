import { create } from 'zustand'
import type { Session } from '@star/api'

export const useAuth = create<{ session: Session | null }>(() => ({ session: null }))
