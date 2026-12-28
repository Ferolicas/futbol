// Longitud máxima de lo que puede escribir el usuario. La usan los formularios
// (maxLength) y las rutas API, que son las que de verdad lo hacen cumplir.
export const INPUT_LIMITS = Object.freeze({
  name: 60,
  email: 100,
  newPassword: 72, // tope real de bcrypt
  password: 128,   // al iniciar sesión, holgado para no dejar fuera a nadie
  message: 500,    // chat, solicitud de liga y pregunta al asistente
  reply: 1000,     // respuestas del administrador
  search: 80,
  url: 500,
});
