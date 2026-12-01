let sessionUser = null;

function setSessionUser(user) {
  if (!user?.id) {
    sessionUser = null;
    return;
  }
  sessionUser = {
    id: Number(user.id),
    nombre: user.nombre,
    usuario: user.usuario,
    rol: user.rol,
  };
}

function getSessionUser() {
  return sessionUser ? { ...sessionUser } : null;
}

function clearSessionUser() {
  sessionUser = null;
}

module.exports = {
  setSessionUser,
  getSessionUser,
  clearSessionUser,
};
