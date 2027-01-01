import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Session } from '@star/api'

export const useAuth = create<{ session: Session | null }>()(persist<{ session: Session | null }>(
  () => ({ session: null }),
  {
    name: 'billiard-staff-session',
    storage: createJSONStorage(() => sessionStorage),
    merge: (saved, current) => {
      const session = (saved as { session?: Session } | undefined)?.session
      return { ...current, session: session?.user.role === 'STAFF' ? session : null }
    },
  },
))
