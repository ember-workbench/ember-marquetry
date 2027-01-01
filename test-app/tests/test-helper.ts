import Application from 'test-app/app'
import config from 'test-app/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { install } from '@harnessed-ts/qunit'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'
// Gives each harness method a `should`: `await spec.text('title').should.equal('Orders')`.
import '@harnessed-ts/should/register'

// Counts each passed `should` check as a QUnit assertion, so QUnit fails a test with no check.
install(QUnit)

export function start() {
  setApplication(Application.create(config.APP))
  setup(QUnit.assert)
  setupEmberOnerrorValidation()
  qunitStart()
}
