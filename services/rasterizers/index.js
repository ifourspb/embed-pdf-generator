const RasterizerManager = require('./rasterizerManager');
const BaseRasterizer = require('./baseRasterizer');
const IframeRasterizer = require('./iframeRasterizer');
const FlourishRasterizer = require('./flourishRasterizer');
const AirtableRasterizer = require('./airtableRasterizer');
const YouTubeRasterizer = require('./youtubeRasterizer');
const TelegramRasterizer = require('./telegramRasterizer');
const OwlRasterizer = require('./owlRasterizer');
const CustomRasterizer = require('./customRasterizer');

// Create manager instance with pre-installed rasterizers
const manager = new RasterizerManager();

// Register built-in rasterizers
// Order matters: more specific first, generic last
manager.register(new FlourishRasterizer());
manager.register(new AirtableRasterizer());
manager.register(new YouTubeRasterizer());
manager.register(new TelegramRasterizer());
manager.register(new OwlRasterizer());
manager.register(new IframeRasterizer());

module.exports = {
  RasterizerManager,
  BaseRasterizer,
  YouTubeRasterizer,
  IframeRasterizer,
  FlourishRasterizer,
  AirtableRasterizer,
  TelegramRasterizer,
  OwlRasterizer,
  CustomRasterizer,
  manager
};
