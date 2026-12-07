package com.ilmoa.app.design

import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

/**
 * WP-5/WP-7 꾸러미의 네이티브 쪽 순수 규칙(Android API 없음 → JVM 단위 테스트).
 * 웹 zip.js listZip + document.js validateBundleEntries와 같은 판정을 낸다(fixtures/bundles.json으로 교차 확인).
 * 네이티브는 압축을 풀지 않고 디스크에 항목을 쓰지 않는다. 전체 검사(해시·디코드·시계)는 웹 bundle.js가 한다.
 */
object DesignPackageRules {
    const val MAX_PACKED = 8 * 1024 * 1024
    const val MAX_UNPACKED = 32 * 1024 * 1024
    const val MAX_IMAGES = 12
    const val EXTENSION = ".ilmoa-design"
    // TODO(확인 필요): 메신저가 사용자 정의 MIME/확장자를 일정모아로 넘기는지 기기 확인 전. 보낼 때는 범용 형식.
    const val SHARE_MIME = "application/octet-stream"
    private val ASSET = Regex("assets/[A-Za-z0-9]+\\.webp")

    class Rejected(val code: String) : Exception(code)

    fun allowedPath(path: String) = path == "design.json" || path == "thumb.webp" || ASSET.matches(path)

    /** 한도를 넘으면 더 읽지 않고 멈춘다(큰 파일로 메모리를 채우지 않게). */
    fun readLimited(input: InputStream, limit: Int = MAX_PACKED): ByteArray {
        val out = java.io.ByteArrayOutputStream(); val buffer = ByteArray(8192); var total = 0
        while (true) {
            val n = input.read(buffer); if (n < 0) break
            total += n; if (total > limit) throw Rejected("TOO_LARGE")
            out.write(buffer, 0, n)
        }
        return out.toByteArray()
    }

    /** null = 통과. 코드: NOT_DESIGN, BUNDLE_SIZE, ZIP_FORMAT, ZIP_ENCRYPTED, ZIP_METHOD, BUNDLE_PATH, BUNDLE_CONTENTS */
    fun precheck(bytes: ByteArray): String? = try { entries(bytes); null } catch (e: Rejected) { e.code }

    data class Entry(val path: String, val size: Long)

    fun entries(bytes: ByteArray): List<Entry> {
        if (bytes.size > MAX_PACKED) throw Rejected("BUNDLE_SIZE")
        if (bytes.size < 4 || bytes[0] != 0x50.toByte() || bytes[1] != 0x4B.toByte() || bytes[2] != 3.toByte() || bytes[3] != 4.toByte()) throw Rejected("NOT_DESIGN")
        if (bytes.size < 22) throw Rejected("ZIP_FORMAT")
        val v = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        fun u16(i: Int) = v.getShort(i).toInt() and 0xFFFF
        fun u32(i: Int) = v.getInt(i).toLong() and 0xFFFFFFFFL
        var eocd = -1
        var i = bytes.size - 22
        while (i >= maxOf(0, bytes.size - 22 - 0xFFFF)) {
            if (u32(i) == 0x06054b50L && i + 22 + u16(i + 20) == bytes.size) { eocd = i; break }
            i--
        }
        if (eocd < 0) throw Rejected("ZIP_FORMAT")
        val count = u16(eocd + 10); val cdSize = u32(eocd + 12); val cdOffset = u32(eocd + 16)
        if (u16(eocd + 4) != 0 || u16(eocd + 6) != 0 || u16(eocd + 8) != count || count == 0xFFFF ||
            cdOffset == 0xFFFFFFFFL || cdOffset + cdSize != eocd.toLong() || count > MAX_IMAGES + 2) throw Rejected("ZIP_FORMAT")
        val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
        val out = mutableListOf<Entry>(); var p = cdOffset.toInt()
        repeat(count) {
            if (p + 46 > eocd || u32(p) != 0x02014b50L) throw Rejected("ZIP_FORMAT")
            val flags = u16(p + 8); val method = u16(p + 10); val packed = u32(p + 20); val size = u32(p + 24)
            val nameLen = u16(p + 28); val extraLen = u16(p + 30); val commentLen = u16(p + 32)
            val external = u32(p + 38); val offset = u32(p + 42)
            if (p + 46 + nameLen + extraLen + commentLen > eocd) throw Rejected("ZIP_FORMAT")
            val path = try { decoder.decode(ByteBuffer.wrap(bytes, p + 46, nameLen)).toString() } catch (_: CharacterCodingException) { throw Rejected("BUNDLE_PATH") }
            if (flags and 0x41 != 0) throw Rejected("ZIP_ENCRYPTED")
            if (method != 0 && method != 8) throw Rejected("ZIP_METHOD")
            if (packed == 0xFFFFFFFFL || size == 0xFFFFFFFFL || offset == 0xFFFFFFFFL) throw Rejected("ZIP_FORMAT")
            val mode = (external ushr 16).toInt() and 0xF000
            val symlink = mode == 0xA000
            val directory = path.endsWith("/") || mode == 0x4000 || (external and 0x10L) != 0L
            if (!allowedPath(path) || symlink || directory || out.any { it.path == path }) throw Rejected("BUNDLE_PATH")
            out.add(Entry(path, size))
            if (out.sumOf { it.size } > MAX_UNPACKED) throw Rejected("BUNDLE_SIZE")
            p += 46 + nameLen + extraLen + commentLen
        }
        if (p != eocd) throw Rejected("ZIP_FORMAT")
        if (out.none { it.path == "design.json" } || out.count { ASSET.matches(it.path) } > MAX_IMAGES) throw Rejected("BUNDLE_CONTENTS")
        return out
    }

    /** 공유 파일 이름: 글자·숫자·공백·_-만, 30자, 비면 design. 경로 문자는 남지 않는다. */
    fun shareFileName(name: String?): String {
        val kept = (name ?: "").codePoints().toArray().filter { Character.isLetterOrDigit(it) || it == ' '.code || it == '_'.code || it == '-'.code }
        val safe = String(kept.toIntArray(), 0, kept.size).trim().replace(Regex("\\s+"), "_").let { s ->
            val cps = s.codePoints().toArray(); String(cps, 0, minOf(30, cps.size))
        }
        return (safe.ifEmpty { "design" }) + EXTENSION
    }

    enum class Incoming { VIEW, SEND, NONE }
    /** 다른 앱에서 연 파일이 디자인 가져오기 후보인가. 실제 판정은 내용 검사로 한다(MIME은 믿지 않는다). */
    fun incomingRoute(action: String?, scheme: String?, hasStream: Boolean): Incoming = when {
        action == "android.intent.action.VIEW" && (scheme == "content" || scheme == "file") -> Incoming.VIEW
        action == "android.intent.action.SEND" && hasStream -> Incoming.SEND
        else -> Incoming.NONE
    }

    // WP-11 인증샷: PNG 한 장만 공유 시트로 보낸다(디자인 꾸러미가 아니라 받은 사람이 적용할 수 없다).
    const val PROOF_MIME = "image/png"
    const val PROOF_FILE = "iljeongmoa_proof.png"
    // TODO(결정필요): 인증샷 크기 상한 32MB는 PRD에 수치가 없는 임시값(기기 화면 크기 PNG 기준).
    const val MAX_PROOF = 32 * 1024 * 1024
    private val PNG = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    /** PNG 서명과 크기만 본다. 꾸러미(zip)·다른 형식은 거절. */
    fun proofImageOk(bytes: ByteArray) = bytes.size in 9..MAX_PROOF && PNG.indices.all { bytes[it] == PNG[it] }

    enum class ApplyRoute { RELOAD, OPEN_PICKER, UNSUPPORTED }
    /** WP-7 ③ 규칙 2·3: 이미 일정모아 배경화면이면 active.json 변경만으로 다시 읽는다(FileObserver). */
    fun applyRoute(liveWallpaperSupported: Boolean, isOurWallpaper: Boolean): ApplyRoute = when {
        isOurWallpaper -> ApplyRoute.RELOAD
        !liveWallpaperSupported -> ApplyRoute.UNSUPPORTED
        else -> ApplyRoute.OPEN_PICKER
    }
}
