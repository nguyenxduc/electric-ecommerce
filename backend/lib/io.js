// Giu tham chieu Socket.IO server cho controller can day/ngat ket noi
// (server.js goi setIO sau khi tao). null khi chay ngoai server (test, job).
let io = null;
export const setIO = (instance) => {
  io = instance;
};
export const getIO = () => io;
/** Closes every socket of a user: the handshake is where a socket proves who it is. */
export const disconnectUser = (userId) => io?.in(`user_${userId}`).disconnectSockets(true);
