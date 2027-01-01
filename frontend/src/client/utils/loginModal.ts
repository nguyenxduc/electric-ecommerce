// Mo modal dang nhap cua Navbar tu bat ky dau (Navbar lang nghe su kien nay)
export const OPEN_LOGIN_EVENT = 'open-login'
export const openLoginModal = () => window.dispatchEvent(new Event(OPEN_LOGIN_EVENT))

let afterLogin: (() => void) | null = null

/** Opens the login modal and runs fn once the user is in. Closing the modal drops it. */
export const openLoginThen = (fn: () => void) => {
  afterLogin = fn
  openLoginModal()
}

export const takeAfterLogin = () => {
  const fn = afterLogin
  afterLogin = null
  return fn
}
