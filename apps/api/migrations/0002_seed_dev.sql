-- Datos semilla para desarrollo local en Ayacucho (no usar en producción)
-- Contraseña de todas las cuentas demo: Anuncia2026!
INSERT INTO users (id, name, email, password_hash, role, district) VALUES
  ('usr-mype-01', 'TecniAyacucho MYPE', 'soporte@tecniayacucho.pe', 'pbkdf2$100000$fIr4PS+zZRpwbusy/eOa7Q==$zCrL1l9HxWb/yjfKNb3k3nupq++W4jquy7+BBN3LjmI=', 'mype', 'Huamanga'),
  ('usr-mype-02', 'Residencial UNSCH', 'cuartos@nazareno.pe', 'pbkdf2$100000$fIr4PS+zZRpwbusy/eOa7Q==$zCrL1l9HxWb/yjfKNb3k3nupq++W4jquy7+BBN3LjmI=', 'mype', 'Jesús Nazareno'),
  ('usr-mype-03', 'Picantería Huamanguina', 'pedidos@huamanguina.pe', 'pbkdf2$100000$fIr4PS+zZRpwbusy/eOa7Q==$zCrL1l9HxWb/yjfKNb3k3nupq++W4jquy7+BBN3LjmI=', 'mype', 'San Juan Bautista'),
  ('usr-cli-01', 'Camila Quispe', 'camila@unsch.edu.pe', 'pbkdf2$100000$fIr4PS+zZRpwbusy/eOa7Q==$zCrL1l9HxWb/yjfKNb3k3nupq++W4jquy7+BBN3LjmI=', 'client', 'Huamanga'),
  ('usr-admin-01', 'Moderador AnunciaEdge', 'admin@anunciaedge.pe', 'pbkdf2$100000$fIr4PS+zZRpwbusy/eOa7Q==$zCrL1l9HxWb/yjfKNb3k3nupq++W4jquy7+BBN3LjmI=', 'admin', 'Huamanga')
ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash;

INSERT OR IGNORE INTO ads (id, user_id, type, title, description, category, district, price_pen, status, is_featured, media_keys) VALUES
  ('ad-offer-01', 'usr-mype-01', 'offer', 'Reparación de laptops y PC a domicilio en Huamanga', 'Mantenimiento preventivo, cambio de disco SSD, formateo e instalación de programas para estudiantes y oficinas en el centro de Huamanga.', 'Tecnología y Reparaciones', 'Huamanga', 65.0, 'active', 1, '[]'),
  ('ad-offer-02', 'usr-mype-02', 'offer', 'Minidepa amoblado cerca a la UNSCH Jesús Nazareno', 'Alquiler de cuarto y minidepartamento amoblado con internet fibra óptica, agua caliente y baño privado a 3 cuadras de la Ciudad Universitaria UNSCH.', 'Vivienda y Cuartos', 'Jesús Nazareno', 420.0, 'active', 1, '[]'),
  ('ad-offer-03', 'usr-mype-03', 'offer', 'Menú ejecutivo y puca picante con delivery rápido', 'Almuerzos criollos ayacuchanos preparados al día con entrega en San Juan Bautista y Huamanga. Descuento para grupos universitarios.', 'Gastronomía y Delivery', 'San Juan Bautista', 14.0, 'active', 0, '[]'),
  ('ad-need-01', 'usr-cli-01', 'need', 'Busco cuarto económico cerca a la UNSCH', 'Estudiante de ingeniería busca habitación con wifi y buena iluminación cerca de la UNSCH o Jesús Nazareno para este semestre.', 'Vivienda y Cuartos', 'Jesús Nazareno', 400.0, 'active', 0, '[]'),
  ('ad-need-02', 'usr-cli-01', 'need', 'Necesito arreglar mi PC urgente hoy en Huamanga', 'Mi laptop no enciende bien y se calienta demasiado, busco técnico confiable en Huamanga para reparación rápida.', 'Tecnología y Reparaciones', 'Huamanga', 80.0, 'active', 0, '[]');
