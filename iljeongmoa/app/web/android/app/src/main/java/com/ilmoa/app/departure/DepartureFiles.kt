package com.ilmoa.app.departure

import android.content.Context
import com.ilmoa.app.wallpaper.*
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** Single native owner and process-wide monitor serialize receivers and Capacitor calls. */
internal class DepartureFiles(val context: Context) {
    companion object { val lock = Any() }
    val prefs = context.getSharedPreferences("departure-runtime", Context.MODE_PRIVATE)
    fun read(path: String): Any? {
        val f = File(context.filesDir, path)
        if (!f.exists()) return null
        require(f.length() <= 8 * 1024 * 1024)
        return Json.parse(f.readText())
    }
    fun obj(path: String) = read(path).obj()
    fun write(path: String, value: Obj) {
        val dest = File(context.filesDir, path); require(dest.parentFile!!.isDirectory || dest.parentFile!!.mkdirs())
        val temp = File(dest.parentFile, dest.name + ".native.tmp")
        FileOutputStream(temp).use { stream -> stream.write(JSONObject(value).toString().toByteArray(Charsets.UTF_8)); stream.fd.sync() }
        check(temp.renameTo(dest)) // same-directory atomic replacement; no pre-delete/copy fallback
    }
    fun history(): Obj {
        val value = read("departure/history.json")
        if (value != null) return value.obj()
        // TODO(DQ-75, DQ-63): no reset/cleanup/restore policy; missing previously initialized ledger fails closed.
        check(!prefs.getBoolean("ledgerInitialized", false))
        val h = o("schema" to "ilmoa.delivery", "version" to 1, "occurrences" to emptyMap<String, Any?>())
        write("departure/history.json", h)
        check(prefs.edit().putBoolean("ledgerInitialized", true).commit())
        return h
    }
    fun records(): List<Obj> {
        val r = read("departure/records.json") ?: return emptyList()
        val v = r.obj(); require(v.s("schema") == "ilmoa.departures" && v.n("version") == 1.0 && v["records"] is List<*>)
        return v.list("records").map { it.obj() }
    }
    fun mergeRecords(incoming: List<Obj>) {
        val merged = records().associateBy { it.s("occurrenceId") }.toMutableMap()
        for (r in incoming) {
            require(r.s("eventId").isNotEmpty() && r.s("occurrenceId").isNotEmpty()); Time.date(r.s("date"))
            val old = merged[r.s("occurrenceId")] ?: o("eventId" to r.s("eventId"), "date" to r.s("date"), "occurrenceId" to r.s("occurrenceId"))
            val added = mutableMapOf<String, Any?>()
            for (field in listOf("departedAt", "arrivedAt", "cancelledAt")) if (r.s(field).isNotEmpty() && old.s(field).isEmpty()) {
                Time.iso(r.s(field)); added[field] = r[field]
            }
            merged[r.s("occurrenceId")] = old + added
        }
        write("departure/records.json", o("schema" to "ilmoa.departures", "version" to 1, "records" to merged.values.toList()))
    }
}
