//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//

// The mongodb driver loads `os` with a dynamic import(), which jest does not support; hand it over instead
const { MongoClient } = require('mongodb')
const { connect } = MongoClient

MongoClient.connect = (url, options) =>
  connect.call(MongoClient, url, { runtimeAdapters: { os: require('os') }, ...options })
