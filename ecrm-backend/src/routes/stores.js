const express = require('express');
const { emailList } = require('../middleware/auth');
const router = express.Router();
const StoreRepository = require('../repositories/StoreRepository');
const { validateWarranty } = require('../services/WarrantyService');

// POST: Registrar una nueva tienda/cliente
router.post('/', async (req, res) => {
  try {
    const storeData = req.body;

    if (!storeData.name || !storeData.plan_type) {
      return res.status(400).json({ 
        success: false, 
        error: 'Los campos name y plan_type son obligatorios.' 
      });
    }

    const warrantyError = validateWarranty(storeData);
    if (warrantyError) return res.status(400).json({ success: false, error: warrantyError });

    const result = await StoreRepository.create(storeData);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    console.error("Error en POST /stores:", error);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// GET: Listar todas las tiendas (Para el Admin y para el Bot de Concorde)
router.get('/', async (req, res) => {
  try {
    const results = await StoreRepository.getAll();
    res.status(200).json({ success: true, data: results });
  } catch (error) {
    console.error("Error en GET /stores:", error);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// GET: Obtener una tienda por ID (O resolver 'cuentacliente' por el correo del usuario)
router.get('/:id', async (req, res) => {
  try {
    let storeId = req.params.id;

    // 🌟 SI VIENE 'cuentacliente', BUSCAMOS LAS TIENDAS VINCULADAS AL CORREO DEL TOKEN
    if (storeId === 'cuentacliente') {
      const userEmail = req.adminUser ? req.adminUser.email : '';
      const stores = await StoreRepository.getAll();
      const correoLimpio = String(userEmail).toLowerCase().trim();
      
      // 🌟 FIX: Buscar TODAS las coincidencias usando includes() de forma segura
      const matchedStores = stores.filter(store => {
        // Coincidencia exacta (includes() mezclaba correos parecidos: ana@x.com ⊂ juana@x.com)
        return emailList(store.emails).includes(correoLimpio);
      });

      if (matchedStores.length > 0) {
        // Combinar permisos (ej. si al menos 1 tienda tiene cooppilot, le damos acceso general al menú)
        const hasCoopPilot = matchedStores.some(s => s.has_cooppilot);
        const baseStore = { ...matchedStores[0], has_cooppilot: hasCoopPilot };
        
        return res.status(200).json({ success: true, data: baseStore });
      } else {
        return res.status(404).json({ success: false, error: 'Tienda no asociada a este correo.' });
      }
    }

    const result = await StoreRepository.getById(storeId);
    if (!result) {
      return res.status(404).json({ success: false, error: 'Tienda no encontrada.' });
    }
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("Error en GET /stores/:id", error);
    res.status(500).json({ success: false, error: 'Error interno del servidor.' });
  }
});

// PUT y PATCH: Actualizar los datos e imagen de la tienda (Incluye asignaciones)
const updateStoreHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const storeData = req.body;

    if (!id) {
      return res.status(400).json({ success: false, error: 'El ID de la tienda es requerido.' });
    }

    const modules = storeData.modules_config;
    if (modules !== undefined && modules !== null && (typeof modules !== 'object' || Array.isArray(modules))) {
      return res.status(400).json({ success: false, error: 'La configuración de módulos no es válida.' });
    }

    // Solo si cambia el plan o la fecha: las ediciones parciales (notas, responsable) siguen igual
    if (storeData.plan_type !== undefined || storeData.warranty_end_date !== undefined) {
      const current = await StoreRepository.getById(id);
      if (!current) {
        return res.status(404).json({ success: false, error: 'La tienda no existe en el sistema.' });
      }
      const warrantyError = validateWarranty(storeData, current);
      if (warrantyError) return res.status(400).json({ success: false, error: warrantyError });
    }

    const result = await StoreRepository.update(id, storeData);
    
    if (!result) {
      return res.status(404).json({ success: false, error: 'La tienda no existe en el sistema.' });
    }

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("Error en ruta de actualización /stores:", error);
    res.status(500).json({ success: false, error: 'Error interno del servidor al actualizar.' });
  }
};

// 🌟 Habilitamos ambas rutas para que Frontend y Backend conecten sin errores
router.patch('/:id', updateStoreHandler);
router.put('/:id', updateStoreHandler);

module.exports = router;