package com.ilmoa.app.design

import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.ilmoa.app.wallpaper.IlmoaWallpaperService
import java.io.File

/**
 * WP-7 A 파일 공유·가져오기와 적용 연결. 판정은 DesignPackageRules(순수), 전체 검사는 웹 bundle.js.
 * 앱은 누구에게 보냈는지 알지 못하고 기록하지 않는다(WP-7 규칙 3). 가져오기만으로 권한을 요청하지 않는다.
 */
@CapacitorPlugin(name = "DesignFiles")
class DesignFilesPlugin : Plugin() {
    private var pendingIncoming: Uri? = null

    private fun readUri(uri: Uri): ByteArray =
        context.contentResolver.openInputStream(uri)?.use { DesignPackageRules.readLimited(it) } ?: throw DesignPackageRules.Rejected("BROKEN")

    private fun result(bytes: ByteArray): JSObject {
        val code = DesignPackageRules.precheck(bytes)
        return if (code != null) JSObject().put("status", "rejected").put("reason", code)
        else JSObject().put("status", "ok").put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
    }
    private fun safely(call: PluginCall, work: () -> JSObject) {
        try { call.resolve(work()) }
        catch (e: DesignPackageRules.Rejected) { call.resolve(JSObject().put("status", "rejected").put("reason", if (e.code == "TOO_LARGE") "BUNDLE_SIZE" else e.code)) }
        catch (e: Exception) { call.reject("파일을 열지 못했어요", e) }
    }

    /** 공유 시트로 보낸다. 캐시 폴더 share/에만 쓰고 FileProvider로 읽기 권한만 준다. */
    @PluginMethod fun share(call: PluginCall) = safely(call) {
        val bytes = Base64.decode(call.getString("data") ?: "", Base64.DEFAULT)
        val code = DesignPackageRules.precheck(bytes)
        if (code != null) return@safely JSObject().put("status", "rejected").put("reason", code)
        val dir = File(context.cacheDir, "share").apply { mkdirs() }
        // 파일 이름 하나를 재사용해 덮어쓴다(지난 공유 파일이 쌓이지 않게).
        val file = File(dir, DesignPackageRules.shareFileName(call.getString("name")))
        file.writeBytes(bytes)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).setType(DesignPackageRules.SHARE_MIME).putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(Intent.createChooser(send, "디자인 보내기").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        JSObject().put("status", "shared")
    }

    /** WP-11 인증샷 공유: 같은 캐시 share/ + FileProvider + ACTION_SEND. 고정 이름 하나를 덮어써 쌓이지 않게 한다.
     * TODO(확인 필요): "공유가 끝나면 지운다" — 공유 시트 종료 시점을 알 수 없어 다음 공유 때 덮어쓴다. */
    @PluginMethod fun shareImage(call: PluginCall) = safely(call) {
        val bytes = Base64.decode(call.getString("data") ?: "", Base64.DEFAULT)
        if (!DesignPackageRules.proofImageOk(bytes)) return@safely JSObject().put("status", "rejected").put("reason", "NOT_PNG")
        val dir = File(context.cacheDir, "share").apply { mkdirs() }
        val file = File(dir, DesignPackageRules.PROOF_FILE)
        file.writeBytes(bytes)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).setType(DesignPackageRules.PROOF_MIME).putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(Intent.createChooser(send, "인증샷 보내기").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        JSObject().put("status", "shared")
    }

    /** 보관함 → 가져오기 → 파일 고르기(나). 시스템 파일 선택기라 저장소 권한이 필요 없다. */
    @PluginMethod fun pick(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        startActivityForResult(call, intent, "picked")
    }
    @ActivityCallback private fun picked(call: PluginCall?, activityResult: ActivityResult) {
        if (call == null) return
        val uri = activityResult.data?.data
        if (uri == null) { call.resolve(JSObject().put("status", "cancelled")); return }
        safely(call) { result(readUri(uri)) }
    }

    /** 다른 앱에서 파일을 일정모아로 연 경우(가). 읽은 뒤 의도를 지워 다시 가져오지 않는다. */
    @PluginMethod fun incoming(call: PluginCall) = safely(call) {
        val uri = pendingIncoming ?: uriOf(activity.intent)
        pendingIncoming = null
        if (uriOf(activity.intent) != null) activity.intent = Intent(activity.intent).setAction(Intent.ACTION_MAIN).setData(null).apply { removeExtra(Intent.EXTRA_STREAM) }
        if (uri == null) JSObject().put("status", "none") else result(readUri(uri))
    }
    override fun handleOnNewIntent(intent: Intent) {
        val uri = uriOf(intent) ?: return
        pendingIncoming = uri
        notifyListeners("incoming", JSObject())
    }
    @Suppress("DEPRECATION")
    private fun uriOf(intent: Intent?): Uri? {
        intent ?: return null
        val stream = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        return when (DesignPackageRules.incomingRoute(intent.action, intent.data?.scheme, stream != null)) {
            DesignPackageRules.Incoming.VIEW -> intent.data
            DesignPackageRules.Incoming.SEND -> stream
            DesignPackageRules.Incoming.NONE -> null
        }
    }

    private fun ours() = ComponentName(context, IlmoaWallpaperService::class.java)
    private fun state(): Pair<Boolean, Boolean> {
        val supported = context.packageManager.hasSystemFeature("android.software.live_wallpaper")
        val current = try { WallpaperManager.getInstance(context).wallpaperInfo?.component } catch (_: Exception) { null }
        return supported to (current == ours())
    }
    @PluginMethod fun wallpaperStatus(call: PluginCall) = safely(call) {
        val (supported, active) = state()
        JSObject().put("supported", supported).put("active", active).put("route", DesignPackageRules.applyRoute(supported, active).name)
    }
    /** 아직 폰 배경으로 지정되지 않았으면 라이브 배경화면 설정 화면으로 보낸다. 사용자가 직접 "설정"을 누른다. */
    @PluginMethod fun openWallpaperPicker(call: PluginCall) = safely(call) {
        val (supported, active) = state()
        when (DesignPackageRules.applyRoute(supported, active)) {
            DesignPackageRules.ApplyRoute.RELOAD -> JSObject().put("status", "active")
            DesignPackageRules.ApplyRoute.UNSUPPORTED -> JSObject().put("status", "unsupported")
            DesignPackageRules.ApplyRoute.OPEN_PICKER -> {
                // TODO(실기기 확인): 기준 기기에서 잠금화면까지 적용되는지·설정 화면 흐름.
                activity.startActivity(Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER)
                    .putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT, ours()))
                JSObject().put("status", "picker")
            }
        }
    }
}
