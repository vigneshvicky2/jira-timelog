package io.github.vigneshvicky2.timelog

import io.github.vigneshvicky2.timelog.data.Attempt
import io.github.vigneshvicky2.timelog.data.Draft
import io.github.vigneshvicky2.timelog.data.Issue
import io.github.vigneshvicky2.timelog.data.JiraApi
import io.github.vigneshvicky2.timelog.data.JiraAuth
import io.github.vigneshvicky2.timelog.data.JiraException
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import kotlin.concurrent.thread

/** Runs the real client against a small fake Jira. */
class AddWorklogTest {
    private val logs = mutableListOf<JSONObject>()
    private var category = "indeterminate"
    private var save = true
    private var code = 201
    private val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())

    init {
        thread(isDaemon = true) {
            while (true) {
                val socket = try { server.accept() } catch (e: SocketException) { break }
                socket.use { answer(it) }
            }
        }
    }

    private fun answer(socket: Socket) {
        val input = socket.getInputStream().bufferedReader()
        val (method, path) = input.readLine().split(" ")
        val headers = generateSequence { input.readLine().takeIf { it.isNotEmpty() } }.toList()
        val length = headers.firstOrNull { it.startsWith("Content-Length:", true) }?.substringAfter(":")?.trim()?.toInt() ?: 0
        val body = CharArray(length).also { b -> var n = 0; while (n < length) n += input.read(b, n, length - n) }.concatToString()
        val (status, reply) = when {
            method == "POST" -> {
                val w = JSONObject(body).put("id", "${logs.size + 1}")
                    .put("author", JSONObject().put("accountId", "me"))
                    .put("created", OffsetDateTime.now().format(JiraApi.STARTED))
                if (save) logs += w
                code to w
            }
            path.substringBefore("?").endsWith("/worklog") -> 200 to JSONObject().put("worklogs", JSONArray(logs))
            else -> 200 to JSONObject().put("fields", JSONObject().put("status",
                JSONObject().put("name", "Open").put("statusCategory", JSONObject().put("key", category))))
        }
        val out = reply.toString().toByteArray()
        socket.getOutputStream().apply {
            write("HTTP/1.1 $status X\r\nContent-Length: ${out.size}\r\nConnection: close\r\n\r\n".toByteArray())
            write(out)
            flush()
        }
    }

    private val api = JiraApi("x", "http://127.0.0.1:${server.localPort}", object : JiraAuth {
        override fun header() = "Basic x"
        override val unauthorizedMessage = ""
    })
    private var draft = Draft(1, LocalDate.of(2026, 12, 30), Issue("AB-1", "Work"), 3600, LocalTime.of(10, 0), "did  things\nand more")

    @After fun stop() = server.close()

    private fun send(allowTodo: Boolean = false): JiraException? = runBlocking {
        try {
            api.addWorklog(draft, ZoneId.systemDefault(), "me", allowTodo) { a: Attempt? -> draft = draft.copy(attempt = a) }
            null
        } catch (e: JiraException) { e }
    }

    @Test fun savedButUnansweredIsNotLoggedTwice() {
        code = 504
        assertNotNull(send())
        assertNotNull(draft.attempt)
        code = 201
        assertNull(send())
        assertEquals(1, logs.size)
    }

    @Test fun neverSavedIsSentOnRetry() {
        code = 504; save = false
        send()
        code = 201; save = true
        assertNull(send())
        assertEquals(1, logs.size)
    }

    @Test fun editedAfterLostReplyExplainsItself() {
        code = 504
        send()
        code = 201
        draft = draft.copy(seconds = 7200)
        assertTrue(send()!!.message!!.contains("already saved 1h on AB-1"))
        assertEquals(1, logs.size)
        assertNull(send())
        assertEquals(2, logs.size)
    }

    @Test fun olderIdenticalEntryIsNotMistakenForTheLostOne() {
        assertNull(send())
        logs[0].put("id", "old").put("created", "2026-01-01T10:00:00.000+0000")
        draft = draft.copy(attempt = Attempt.of(draft, emptySet()))
        assertNull(send())
        assertEquals(2, logs.size)
    }

    @Test fun refusalLeavesNoAttempt() {
        code = 400; save = false
        assertNotNull(send())
        assertNull(draft.attempt)
    }

    @Test fun todoTicketsAreRefusedExceptTimeOff() {
        category = "new"
        assertTrue(send()!!.message!!.contains("Move it to In Progress"))
        assertEquals(0, logs.size)
        assertNull(send(allowTodo = true))
        assertEquals(1, logs.size)
    }
}
