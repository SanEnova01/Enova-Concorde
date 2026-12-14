const db = require('../config/db');
const crypto = require('crypto');
const { toDateText } = require('../services/WarrantyService');

// La fecha de garantía sale siempre como texto YYYY-MM-DD (sin hora ni zona horaria)
const withWarrantyText = (store) =>
  (store && store.warranty_end_date ? { ...store, warranty_end_date: toDateText(store.warranty_end_date) } : store);

class StoreRepository {
  static async create(storeData) {
    try {
      const storeId = storeData.id || crypto.randomUUID();

      const row = {
        id: storeId,
        name: storeData.name,
        web: storeData.web || null,
        emails: storeData.emails || null,
        phone: storeData.phone || null,
        plan_type: storeData.plan_type,
        tecnologia: storeData.tecnologia || null,
        notes: storeData.notes || null,
        logo_url: storeData.logo_url || null,
        has_cooppilot: storeData.has_cooppilot || false,
        assigned_to: storeData.assigned_to || null, // 🌟 GUARDA EL RESPONSABLE
        ticket_count: 0 
      };
      if (storeData.warranty_end_date) row.warranty_end_date = storeData.warranty_end_date;

      const [newStore] = await db('stores').insert(row).returning('*');

      return withWarrantyText(newStore);
    } catch (error) {
      throw new Error('Error al registrar la tienda: ' + error.message);
    }
  }

  static async getAll() {
    try {
      const stores = await db('stores')
        .select('stores.*')
        .select(db.raw('(SELECT COUNT(*)::int FROM tickets WHERE tickets.store_id = stores.id) as ticket_count'))
        .orderBy('stores.name', 'asc');
      return stores.map(withWarrantyText);
    } catch (error) {
      throw new Error('Error al obtener las tiendas: ' + error.message);
    }
  }

  static async getById(id) {
    try {
      const store = await db('stores')
        .select('stores.*')
        .select(db.raw('(SELECT COUNT(*)::int FROM tickets WHERE tickets.store_id = stores.id) as ticket_count'))
        .where({ 'stores.id': id })
        .first();
      return withWarrantyText(store);
    } catch (error) {
      throw new Error('Error al obtener la tienda: ' + error.message);
    }
  }

  static async update(id, storeData) {
    try {
      delete storeData.id;

      const updatePayload = {
        name: storeData.name,
        web: storeData.web,
        emails: storeData.emails,
        phone: storeData.phone,
        plan_type: storeData.plan_type,
        tecnologia: storeData.tecnologia,
        logo_url: storeData.logo_url, 
        notes: storeData.notes
      };

      if (typeof storeData.has_cooppilot !== 'undefined') {
        updatePayload.has_cooppilot = storeData.has_cooppilot;
      }
      if (typeof storeData.has_tracking !== 'undefined') {
        updatePayload.has_tracking = storeData.has_tracking;
      }
      if (typeof storeData.has_returns !== 'undefined') {
        updatePayload.has_returns = storeData.has_returns;
      }
      // 🌟 PERMITE ACTUALIZAR EL RESPONSABLE DESDE LA TABLA
      if (typeof storeData.assigned_to !== 'undefined') {
        updatePayload.assigned_to = storeData.assigned_to;
      }
      if (typeof storeData.warranty_end_date !== 'undefined') {
        updatePayload.warranty_end_date = storeData.warranty_end_date || null;
      }

      // Módulos visibles por cliente (columna jsonb). Solo se toca si viene en la petición.
      if (typeof storeData.modules_config !== 'undefined') {
        updatePayload.modules_config = storeData.modules_config === null ? null : JSON.stringify(storeData.modules_config);
      }

      const [updatedStore] = await db('stores')
        .where({ id: id })
        .update(updatePayload)
        .returning('*');

      return withWarrantyText(updatedStore);
    } catch (error) {
      throw new Error('Error al actualizar el registro en la base de datos: ' + error.message);
    }
  }
}

module.exports = StoreRepository;