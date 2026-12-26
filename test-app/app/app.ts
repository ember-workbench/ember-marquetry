import Application from '@ember/application'
import compatModules from '@embroider/virtual/compat-modules'
import Resolver from 'ember-resolver'
import loadInitializers from 'ember-load-initializers'
import config from 'test-app/config/environment'
import '@ember-joinery/ember/tokens.css'
import '@ember-joinery/ember/joinery.css'
import '@ember-marquetry/joinery/marquetry.css'
import './styles/demo.css'
// The shared header and footer of the Workbench: the copy of the kit (workbench-footer.json).
import '../../scripts/workbench-footer/footer.css'
import { setupMarquetryForms } from '@ember-marquetry/formwright'

setupMarquetryForms()

export default class App extends Application {
  modulePrefix = config.modulePrefix
  podModulePrefix = config.podModulePrefix
  Resolver = Resolver.withModules(compatModules)
}

loadInitializers(App, config.modulePrefix, compatModules)
