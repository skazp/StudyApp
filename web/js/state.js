// Wspólny stan aplikacji (zalogowany użytkownik).
export const state = {
  session: null,
  user: null, // { id, email }
  profile: null, // { id, username, role }
  get isAdmin() {
    return this.profile?.role === "admin";
  },
};
