import Application from '@ember/application'
import compatModules from '@embroider/virtual/compat-modules'
import Resolver from 'ember-resolver'
import loadInitializers from 'ember-load-initializers'
import config from 'docs-app/config/environment'
import { setupMarquetryForms } from '@ember-marquetry/formwright'
// The guide's CSS first: it declares the cascade layers, so Joinery's rules win over the guide's.
import './styles/app.css'
// The shared styles of the Workbench guides, kept out of the previews (workbench-guide-css.mjs).
import 'virtual:workbench-guide.css'
// The default theme, for anything outside a preview; each preview sets its own (example.gts).
import '@ember-joinery/ember/tokens.css'
// Every Joinery style, each scoped to the previews that pick it (joinery-css.mjs).
import 'virtual:joinery-styles.css'
// The layout parts of the Marquetry catalog: Stack, Grid, Split, GridAreas, the page templates.
import '@ember-marquetry/joinery/marquetry.css'
// The examples' own layout.
import './styles/examples.css'
// The Ember Workbench header and footer: a copy of the kit CSS (workbench-footer.json).
import './styles/workbench-footer.css'

export default class App extends Application {
  modulePrefix = config.modulePrefix
  podModulePrefix = config.podModulePrefix
  Resolver = Resolver.withModules(compatModules)
}

loadInitializers(App, config.modulePrefix, compatModules)

// Joinery's controls and field layouts in Formwright, for the forms of the catalog.
setupMarquetryForms()
