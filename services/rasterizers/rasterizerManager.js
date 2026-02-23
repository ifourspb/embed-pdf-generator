const logger = require('../../utils/logger');

class RasterizerManager {
  constructor() {
    this.rasterizers = [];
  }

  // Register rasterizer
  register(rasterizer) {
    if (!rasterizer || typeof rasterizer.canHandle !== 'function' || typeof rasterizer.rasterize !== 'function') {
      throw new Error('Invalid rasterizer: must implement canHandle and rasterize methods');
    }
    
    this.rasterizers.push(rasterizer);
    logger.info(`✅ Зарегистрирован растеризатор: ${rasterizer.name || rasterizer.constructor.name}`);
  }

  // Remove rasterizer by name
  unregister(rasterizerName) {
    const index = this.rasterizers.findIndex(r => 
      (r.name === rasterizerName) || (r.constructor.name === rasterizerName)
    );
    
    if (index !== -1) {
      const removed = this.rasterizers.splice(index, 1)[0];
      logger.info(`❌ Удален растеризатор: ${removed.name || removed.constructor.name}`);
      return true;
    }
    
    return false;
  }

  // Get list of all rasterizers
  getRasterizers() {
    return this.rasterizers.map(r => ({
      name: r.name || r.constructor.name,
      type: r.constructor.name
    }));
  }

  // Get all selectors from registered rasterizers
  getAllSelectors() {
    const selectors = new Set();
    for (const rasterizer of this.rasterizers) {
      const rasterizerSelectors = rasterizer.getSelectors();
      rasterizerSelectors.forEach(selector => selectors.add(selector));
    }
    return Array.from(selectors);
  }

  // Main method for rasterizing all elements on page
  async rasterizeAll(page, selectors = null) {
    if (!selectors) {
      // Collect selectors from all registered rasterizers
      selectors = this.getAllSelectors();
    }

    logger.info(`🔄 Начинаем растеризацию с ${this.rasterizers.length} растеризаторами`);
    logger.info(`📋 Обрабатываем селекторы: ${selectors.join(', ')}`);

    for (const selector of selectors) {
      const elements = await page.$$(selector);
      logger.info(`📋 Найдено ${elements.length} элементов с селектором: ${selector}`);

      for (const element of elements) {
        // Find suitable rasterizer
        const rasterizer = await this.findRasterizer(page, element);
        
        if (rasterizer) {
          logger.info(`🎯 Применяем растеризатор ${rasterizer.name} к элементу`);
          await rasterizer.rasterize(page, element);
        } else {
          logger.debug(`⏭️ Пропускаем элемент - нет подходящего растеризатора`);
        }
      }
    }

    logger.info('✅ Растеризация завершена');
  }

  // Find suitable rasterizer for element
  async findRasterizer(page, element) {
    for (const rasterizer of this.rasterizers) {
      try {
        if (await rasterizer.canHandle(page, element)) {
          return rasterizer;
        }
      } catch (error) {
        logger.warn(`Ошибка в растеризаторе ${rasterizer.name}:`, error?.message || error);
      }
    }
    return null;
  }

  // Clear all rasterizers
  clear() {
    this.rasterizers = [];
    logger.info('🧹 Все растеризаторы очищены');
  }
}

module.exports = RasterizerManager;
