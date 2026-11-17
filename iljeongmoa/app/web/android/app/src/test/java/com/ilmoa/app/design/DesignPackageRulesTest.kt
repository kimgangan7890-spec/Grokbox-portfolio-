package com.ilmoa.app.design

import com.ilmoa.app.wallpaper.*
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.util.Base64
import java.util.zip.ZipInputStream

class DesignPackageRulesTest {
    private val fixture = Json.parse(javaClass.classLoader!!.getResource("bundles.json")!!.readText()).obj()
    private fun cases() = fixture.list("cases").map { it.obj() }
    private fun bytes(c: Obj) = Base64.getDecoder().decode(c.s("base64"))

    @Test fun nativePrecheckAgreesWithWebForEverySharedCase() {
        assertTrue(cases().size >= 10)
        for (c in cases()) assertEquals(c.s("name"), c["expect"] as String?, DesignPackageRules.precheck(bytes(c)))
    }

    @Test fun webMadeShareIsReadableAndPassesClockCheckOnNativeAfterImport() {
        val valid = cases().first { it.s("name") == "valid-share" }
        val names = mutableListOf<String>(); var json: String? = null
        ZipInputStream(ByteArrayInputStream(bytes(valid))).use { zip ->
            while (true) { val e = zip.nextEntry ?: break; names += e.name; val body = zip.readBytes(); if (e.name == "design.json") json = body.toString(Charsets.UTF_8) }
        }
        assertEquals(listOf("design.json", "assets/a1.webp"), names)
        val design = DesignDocument.read(json)
        assertNotNull(design)
        assertEquals(listOf("clock.digital", "image", "path"), design!!.list("layers").map { it.obj().s("type") })
        assertEquals("pass", ClockCheck.check(design, Viewport(1080.0, 2400.0)).s("status"))
        // 공유 꾸러미에 개인 데이터 자리가 없다.
        for (k in listOf("events", "snapshot", "accountId", "email", "upcoming")) assertFalse(json!!.contains("\"$k\""))
    }

    @Test fun oversizedInputStopsReadingAtLimit() {
        val big = object : java.io.InputStream() { var n = 0L; override fun read() = if (n++ < 100_000_000) 0 else -1
            override fun read(b: ByteArray, off: Int, len: Int): Int { n += len; return len } }
        val e = assertThrows(DesignPackageRules.Rejected::class.java) { DesignPackageRules.readLimited(big, 1024) }
        assertEquals("TOO_LARGE", e.code)
        assertTrue(big.n < 1024 + 8192 * 2)
        assertArrayEquals(byteArrayOf(1, 2), DesignPackageRules.readLimited(ByteArrayInputStream(byteArrayOf(1, 2))))
    }

    @Test fun packageLargerThan8MiBIsRejectedBeforeParsing() {
        assertEquals("BUNDLE_SIZE", DesignPackageRules.precheck(ByteArray(DesignPackageRules.MAX_PACKED + 1)))
    }

    @Test fun shareFileNameCannotEscapeShareFolder() {
        assertEquals("etcpasswd.ilmoa-design", DesignPackageRules.shareFileName("../../etc/passwd"))
        assertEquals("design.ilmoa-design", DesignPackageRules.shareFileName(null))
        assertEquals("내_책상_시계.ilmoa-design", DesignPackageRules.shareFileName(" 내 책상  시계 "))
        assertEquals(30 + ".ilmoa-design".length, DesignPackageRules.shareFileName("가".repeat(50)).length)
    }

    @Test fun incomingRouteOnlyAcceptsFileIntents() {
        assertEquals(DesignPackageRules.Incoming.VIEW, DesignPackageRules.incomingRoute("android.intent.action.VIEW", "content", false))
        assertEquals(DesignPackageRules.Incoming.NONE, DesignPackageRules.incomingRoute("android.intent.action.VIEW", "ilmoa", false))
        assertEquals(DesignPackageRules.Incoming.NONE, DesignPackageRules.incomingRoute("android.intent.action.VIEW", "https", false))
        assertEquals(DesignPackageRules.Incoming.SEND, DesignPackageRules.incomingRoute("android.intent.action.SEND", null, true))
        assertEquals(DesignPackageRules.Incoming.NONE, DesignPackageRules.incomingRoute("android.intent.action.SEND", null, false))
        assertEquals(DesignPackageRules.Incoming.NONE, DesignPackageRules.incomingRoute("android.intent.action.MAIN", null, false))
    }

    @Test fun proofShotShareAcceptsOnlyPng() {
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13)
        assertTrue(DesignPackageRules.proofImageOk(png))
        assertFalse(DesignPackageRules.proofImageOk(byteArrayOf(0x50, 0x4B, 3, 4, 0, 0, 0, 0, 0, 0))) // 디자인 꾸러미(zip)
        assertFalse(DesignPackageRules.proofImageOk(png.copyOf(8)))
    }
    @Test fun applyRouteUsesPickerOnlyWhenNotYetOurWallpaper() {
        assertEquals(DesignPackageRules.ApplyRoute.RELOAD, DesignPackageRules.applyRoute(true, true))
        assertEquals(DesignPackageRules.ApplyRoute.OPEN_PICKER, DesignPackageRules.applyRoute(true, false))
        assertEquals(DesignPackageRules.ApplyRoute.UNSUPPORTED, DesignPackageRules.applyRoute(false, false))
    }
}
