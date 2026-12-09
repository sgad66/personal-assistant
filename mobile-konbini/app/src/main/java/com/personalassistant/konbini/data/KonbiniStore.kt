package com.personalassistant.konbini.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.first
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.encodeToString

private val Context.konbiniDataStore by preferencesDataStore(name = "konbini_receipt_store")

class KonbiniStore(private val context: Context) {
    private val keyPairing = stringPreferencesKey("pairing_v1")
    private val keyPrefs = stringPreferencesKey("prefs_v1")
    private val keyReceipts = stringPreferencesKey("receipts_v1")
    private val keySnapshot = stringPreferencesKey("snapshot_v1")
    private val keyOutbox = stringPreferencesKey("outbox_v1")
    private val keyLocalEvents = stringPreferencesKey("local_events_v1")

    suspend fun loadPairing(): PairingConfig {
        val raw = context.konbiniDataStore.data.first()[keyPairing] ?: return PairingConfig()
        return runCatching { KonbiniJson.decodeFromString<PairingConfig>(raw) }.getOrDefault(PairingConfig())
    }

    suspend fun savePairing(config: PairingConfig) {
        context.konbiniDataStore.edit { it[keyPairing] = KonbiniJson.encodeToString(config) }
    }

    suspend fun clearPairing() {
        context.konbiniDataStore.edit { it.remove(keyPairing) }
    }

    suspend fun loadPrefs(): KonbiniPreferences {
        val raw = context.konbiniDataStore.data.first()[keyPrefs] ?: return KonbiniPreferences()
        return runCatching { KonbiniJson.decodeFromString<KonbiniPreferences>(raw) }.getOrDefault(KonbiniPreferences())
    }

    suspend fun savePrefs(prefs: KonbiniPreferences) {
        context.konbiniDataStore.edit { it[keyPrefs] = KonbiniJson.encodeToString(prefs) }
    }

    suspend fun loadReceipts(): List<ThermalReceipt> {
        val raw = context.konbiniDataStore.data.first()[keyReceipts] ?: return emptyList()
        return runCatching {
            KonbiniJson.decodeFromString(ListSerializer(ThermalReceipt.serializer()), raw)
        }.getOrDefault(emptyList())
    }

    suspend fun saveReceipts(receipts: List<ThermalReceipt>) {
        val trimmed = receipts.take(160)
        context.konbiniDataStore.edit {
            it[keyReceipts] = KonbiniJson.encodeToString(ListSerializer(ThermalReceipt.serializer()), trimmed)
        }
    }

    suspend fun loadSnapshot(): SnapshotDto {
        val raw = context.konbiniDataStore.data.first()[keySnapshot] ?: return SnapshotDto()
        return runCatching { KonbiniJson.decodeFromString<SnapshotDto>(raw) }.getOrDefault(SnapshotDto())
    }

    suspend fun saveSnapshot(snapshot: SnapshotDto) {
        context.konbiniDataStore.edit { it[keySnapshot] = KonbiniJson.encodeToString(snapshot) }
    }

    suspend fun loadOutbox(): List<OutboxEntry> {
        val raw = context.konbiniDataStore.data.first()[keyOutbox] ?: return emptyList()
        return runCatching {
            KonbiniJson.decodeFromString(ListSerializer(OutboxEntry.serializer()), raw)
        }.getOrDefault(emptyList())
    }

    suspend fun saveOutbox(items: List<OutboxEntry>) {
        context.konbiniDataStore.edit {
            it[keyOutbox] = KonbiniJson.encodeToString(ListSerializer(OutboxEntry.serializer()), items.take(40))
        }
    }

    suspend fun loadLocalEvents(): List<ScheduleEventDto> {
        val raw = context.konbiniDataStore.data.first()[keyLocalEvents] ?: return emptyList()
        return runCatching {
            KonbiniJson.decodeFromString(ListSerializer(ScheduleEventDto.serializer()), raw)
        }.getOrDefault(emptyList())
    }

    suspend fun saveLocalEvents(items: List<ScheduleEventDto>) {
        context.konbiniDataStore.edit {
            it[keyLocalEvents] = KonbiniJson.encodeToString(ListSerializer(ScheduleEventDto.serializer()), items.take(100))
        }
    }
}
