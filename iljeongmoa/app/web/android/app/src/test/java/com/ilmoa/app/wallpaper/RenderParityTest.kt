package com.ilmoa.app.wallpaper

import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

@RunWith(Parameterized::class)
class RenderParityTest(private val case: Map<String, Any?>) {
    companion object {
        @JvmStatic @Parameterized.Parameters(name = "{index}")
        fun cases(): Collection<Array<Any>> {
            val stream = requireNotNull(RenderParityTest::class.java.classLoader?.getResourceAsStream("parity.json"))
            val fixture = stream.bufferedReader(Charsets.UTF_8).use { Json.parse(it.readText()).obj() }
            return fixture.list("cases").map { arrayOf<Any>(it.obj()) }
        }
    }
    @Test fun sameInputProducesSameCommands() {
        val input = case["input"].obj()
        compare(case["expected"], RenderPlan.create(input, input["assetStates"].obj()), case.s("name"))
    }
    private fun compare(expected: Any?, actual: Any?, path: String) {
        when (expected) {
            is Number -> { assertTrue("$path must be numeric", actual is Number); assertEquals(path, expected.toDouble(), (actual as Number).toDouble(), 0.000001) }
            is Map<*, *> -> { assertTrue("$path must be object", actual is Map<*, *>); val a = actual.obj(); val e = expected.obj(); assertEquals("$path keys", e.keys, a.keys); e.forEach { (key, value) -> compare(value, a[key], "$path.$key") } }
            is List<*> -> { assertTrue("$path must be array", actual is List<*>); val a = actual as List<*>; assertEquals("$path length", expected.size, a.size); expected.forEachIndexed { i, value -> compare(value, a[i], "$path[$i]") } }
            else -> assertEquals(path, expected, actual)
        }
    }
}
