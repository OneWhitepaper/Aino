export interface AccountPageTranslations {
  description: string
  profileDescription: string
  serviceDescription: string
  editNameDescription: string
  signOutTitle: string
  signOutDescription: string
  exactBalance: string
  noSubscriptionsDescription: string
  remaining: string
  subscriptionActive: string
  devicesDescription: string
  deviceIdentifier: string
  historyTitle: string
  historyDescription: string
  refreshHistory: string
  filters: string
  toggleFilters: string
  columns: {
    order: string
    created: string
    amount: string
    status: string
    actions: string
  }
  viewOrder: string
}

export interface AccountLoginCopy {
  loginHelp: string
}

export interface PlatformWalletCopy {
  title: string
  available: string
  frozen: string
  refresh: string
  updated: string
  subscriptions: string
  noSubscriptions: string
  unlimited: string
  expires: string
  paymentDisabled: string
  personalAvailable: string
  fundingSource: string
  fundingUnknown: string
  personalNotSelected: string
  team: string
  teamBalance: string
  memberRemaining: string
  reservationNotice: string
  teamInactive: string
  teamUnavailable: string
  fundingModes: {
    personal_first: string
    personal_only: string
    team_first: string
    team_only: string
    subscription_first: string
    subscription_only: string
  }
}

export interface AccountSurfaceTranslations {
  accountPage: AccountPageTranslations
  platformWallet: PlatformWalletCopy
}
