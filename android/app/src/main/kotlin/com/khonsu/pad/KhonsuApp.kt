package com.khonsu.pad

import android.app.Application
import com.khonsu.pad.data.PairingStore
import com.khonsu.pad.data.ProfileStore

class KhonsuApp : Application() {
    lateinit var profiles: ProfileStore
        private set
    lateinit var pairings: PairingStore
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        profiles = ProfileStore(this)
        pairings = PairingStore(this)
    }

    companion object {
        lateinit var instance: KhonsuApp
            private set
    }
}
