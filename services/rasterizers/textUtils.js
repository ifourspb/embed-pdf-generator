const config = require('../../config');

/**
 * Utility for working with rasterizer texts
 */
class TextUtils {
  /**
   * Replaces placeholders in text with values
   * @param {string} template - Text template with placeholders
   * @param {Object} replacements - Object with replacements
   * @returns {string} - Text with replaced placeholders
   */
  static replacePlaceholders(template, replacements) {
    let result = template;
    for (const [key, value] of Object.entries(replacements)) {
      result = result.replace(new RegExp(`{${key}}`, 'g'), value);
    }
    return result;
  }

  /**
   * Gets text for Telegram rasterizer
   * @param {string} type - Text type ('linkText' or 'altText')
   * @param {Object} data - Data for replacement
   * @returns {string} - Ready text
   */
  static getTelegramText(type, data) {
    const template = config.rasterizers.texts.telegram[type];
    return this.replacePlaceholders(template, data);
  }

  /**
   * Gets text for YouTube rasterizer
   * @param {string} type - Text type ('linkText', 'altText' or 'titleText')
   * @param {Object} data - Data for replacement
   * @returns {string} - Ready text
   */
  static getYouTubeText(type, data) {
    const template = config.rasterizers.texts.youtube[type];
    return this.replacePlaceholders(template, data);
  }

  /**
   * Gets text for Flourish rasterizer
   * @param {string} type - Text type ('altText')
   * @param {Object} data - Data for replacement
   * @returns {string} - Ready text
   */
  static getFlourishText(type, data) {
    const template = config.rasterizers.texts.flourish[type];
    return this.replacePlaceholders(template, data);
  }
}

module.exports = TextUtils;
